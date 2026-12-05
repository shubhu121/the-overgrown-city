// Final checks: frame cost, audio signal, determinism, load time.
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const path = require('path');
const url = 'file://' + path.resolve(__dirname, '..', 'output', 'the-overgrown-city.html');
const run = (page, fn, arg) => page.evaluate(fn, arg);
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  const open = async q => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
    page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('[console.error] ' + m.text()); });
    const t0 = Date.now();
    await page.goto(url + '?' + q);
    await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
    return { page, loadMs: Date.now() - t0 };
  };
  // ---- frame cost ----
  let o = await open('manual=1&seed=1');
  const perf = await run(o.page, () => {
    const g = window.__game, out = {};
    g.start(); game.howto = 0;
    const time = (label, n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) render(); out[label] = +((performance.now() - t0) / n).toFixed(2); };
    g.teleport('R01', 20, 14); g.step(10); time('render R01 day', 120);
    game.tod.phase = 2; game.rain.on = true; game.rain.v = 1; game.rain.timer = 9999; g.step(120); time('render R01 night+rain', 120);
    game.rain.on = false; game.rain.v = 0; game.tod.phase = 0;
    g.teleport('R08', 30, 14); g.step(10); time('render R08 water', 120);
    g.teleport('R16', 40, 14); g.step(10); time('render R16 temple', 120);
    g.teleport('R12', 20, 13); g.step(200); time('render R12 boss', 120);
    const t0 = performance.now(); for (let i = 0; i < 600; i++) stepSim(); out.stepMs = +((performance.now() - t0) / 600).toFixed(3);
    return out;
  });
  console.log('load ms', o.loadMs, 'perf', JSON.stringify(perf));
  await o.page.close();
  // ---- audio ----
  o = await open('manual=1&seed=1');
  const audio = await run(o.page, async () => {
    const A = window.AudioSys, out = { started: A.isStarted() };
    A.start(); A.resume();
    await new Promise(r => setTimeout(r, 300));
    out.started = A.isStarted(); out.ctx = window.__audio.ctx ? window.__audio.ctx.state : 'none';
    out.nodes = !!(window.__audio.master && window.__audio.analyser);
    const peak = async ms => { const an = window.__audio.analyser, buf = new Float32Array(an.fftSize); let pk = 0; const t0 = performance.now(); while (performance.now() - t0 < ms) { an.getFloatTimeDomainData(buf); for (let i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i])); await new Promise(r => setTimeout(r, 15)); } return +pk.toFixed(4); };
    out.before = await peak(200);
    A.sfx('grapple_release'); out.grapple_release = await peak(400);
    A.sfx('beetle'); out.beetle = await peak(500);
    A.sfx('hit'); out.hit = await peak(400);
    A.setArea('temple'); for (let i = 0; i < 600; i++) A.tick(i); out.music = await peak(2500);
    A.toggleMute(); await new Promise(r => setTimeout(r, 200)); out.muted = await peak(300); A.toggleMute();
    return out;
  });
  console.log('audio', JSON.stringify(audio));
  await o.page.close();
  // ---- determinism ----
  const seq = async q => {
    const p = await open(q);
    const r = await run(p.page, () => {
      const g = window.__game; g.start(); g.input(['right']); for (let i = 0; i < 200; i++) stepSim();
      g.input(['right', 'jump']); for (let i = 0; i < 40; i++) stepSim(); g.input(['right', 'strike']); for (let i = 0; i < 300; i++) stepSim();
      g.input(null); for (let i = 0; i < 300; i++) stepSim();
      return JSON.stringify([g.player.x, g.player.y, g.player.vx, g.player.vy, g.health, game.frame, parts.length, game.rain.v, game.tod.phase, game.ents.filter(e => e.type === 'beetle').map(e => [e.x, e.dir, e.state])]);
    });
    await p.page.close();
    return r;
  };
  const a = await seq('manual=1&seed=1'), b = await seq('manual=1&seed=1'), c = await seq('manual=1&seed=2');
  console.log('determinism seed1==seed1:', a === b, '| seed1!=seed2:', a !== c);
  console.log(a);
  if (errs.length) console.log(errs.slice(0, 10).join('\n'));
  await browser.close();
})();
