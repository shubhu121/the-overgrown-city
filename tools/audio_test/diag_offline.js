/* ------------------------------------------------------------------
   Diagnostic: attribute an offline-render peak to a single bus.
   Renders one area offline keeping only the listed buses connected to
   the master (buildGraph order: 0 sfx, 1 music, 2 ambience, 3 loop,
   4 delay out) and prints a per-half-second peak envelope.
     node /workspace/tools/audio_test/diag_offline.js <area> <frames> <keep>
     e.g. node diag_offline.js temple 600 1     (music bus only)
   ------------------------------------------------------------------ */
'use strict';
const path = require('path');
const { chromium } = require('/usr/local/lib/node_modules/playwright');

const AREA = process.argv[2] || 'temple';
const FRAMES = Number(process.argv[3] || 600);
const KEEP = process.argv[4] || 'all';

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext();
  const url = 'file://' + path.resolve(__dirname, 'harness.html');

  const pg = await context.newPage();
  pg.on('pageerror', (e) => console.log('  pageerror: ' + e.message));
  await pg.goto(url);
  await pg.waitForFunction(() => !!window.AudioSys && !!window.H);

  const out = await pg.evaluate(async ([frames, area, keep]) => {
    const origConnect = AudioNode.prototype.connect;
    const conns = [];
    AudioNode.prototype.connect = function (dest) {
      conns.push([this, dest]);
      return origConnect.apply(this, arguments);
    };
    // log every scheduled source so we can see what stacks in a window
    const log = [];
    const oscStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (t) {
      log.push({ kind: 'osc', type: this.type, t: t || 0, f: this.frequency.value });
      return oscStart.apply(this, arguments);
    };
    const bufStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (t, off, dur) {
      log.push({ kind: 'noise', t: t || 0, dur: dur || 0 });
      return bufStart.apply(this, arguments);
    };
    const OAC = window.OfflineAudioContext;
    const seconds = frames / 60 + 1;
    window.AudioContext = function () { return new OAC(1, Math.ceil(44100 * seconds), 44100); };
    const A = window.AudioSys;
    A.reseed(12345);
    A.start();
    const c = window.__audio.ctx;

    const intoMaster = conns.filter((x) => x[1] === window.__audio.master).map((x) => x[0]);
    const labels = ['sfx', 'music', 'ambience', 'loop', 'delayOut'];
    const info = intoMaster.map((n, i) => labels[i] + '(gain=' + n.gain.value.toFixed(3) + ')');
    if (keep !== 'all') {
      const want = String(keep).split(',').map(Number);
      intoMaster.forEach((n, i) => { if (want.indexOf(i) < 0) n.disconnect(); });
    }

    let fake = 0;
    Object.defineProperty(c, 'currentTime', { configurable: true, get: function () { return fake; } });
    A.setArea(area);
    for (let i = 0; i < frames; i++) { fake += 1 / 60; A.tick(i); }
    const buf = await c.startRendering();
    const d = buf.getChannelData(0);
    const W = 22050;
    const env = [];
    for (let i = 0; i + W <= d.length; i += W) {
      let m = 0;
      for (let j = i; j < i + W; j++) { const a = Math.abs(d[j]); if (a > m) m = a; }
      env.push(Math.round(m * 10000) / 10000);
    }
    let pk = 0, at = 0;
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > pk) { pk = a; at = i; }
    }
    const from = (log.length <= 120) ? 0 : 8.4;   // small runs: show everything
    const win = log.filter((e) => e.t >= from && e.t <= from + 1.6)
                   .map((e) => (e.kind === 'osc' ? (e.type + '@' + e.f.toFixed(0) + 'Hz') : 'noise') + '@' + e.t.toFixed(3));
    return { info: info, env: env, peak: pk, peakAt: at / 44100, logCount: log.length, win: win };
  }, [FRAMES, AREA, KEEP]);

  console.log('area=' + AREA + ' frames=' + FRAMES + ' keep=' + KEEP);
  console.log('  buses into master: ' + out.info.join(', '));
  console.log('  peak ' + out.peak.toFixed(4) + ' at t=' + out.peakAt.toFixed(2) + 's');
  console.log('  scheduled sources: ' + out.logCount);
  console.log('  sources in [8.4,10.0]:');
  for (const e of out.win) console.log('     ' + e);
  let line = '  env:';
  for (let i = 0; i < out.env.length; i++) line += ' ' + out.env[i].toFixed(3);
  console.log(line);
  await browser.close();
})().catch((e) => { console.error('DIAG ERROR', e); process.exit(2); });
