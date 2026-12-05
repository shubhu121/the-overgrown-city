/* ------------------------------------------------------------------
   Playwright driver for the AudioSys module test harness.
     node /workspace/tools/audio_test/run_test.js
   ------------------------------------------------------------------ */
'use strict';

const path = require('path');
const { chromium } = require('/usr/local/lib/node_modules/playwright');

const AREAS = ['canopy', 'ruin', 'tunnel', 'flooded', 'crystal', 'temple', 'boss'];

const SFX_NAMES = [
  'step_stone', 'step_moss', 'step_water', 'jump', 'land', 'wall_jump',
  'swing', 'hit', 'kill', 'hurt',
  'pickup', 'relic', 'plume', 'shrine',
  'grapple_fire', 'grapple_latch', 'grapple_release', 'grapple_miss',
  'lever', 'gate', 'crumble', 'break', 'splash',
  'beetle', 'bat', 'snake', 'statue_wake', 'statue_step', 'statue_throw',
  'boss_roar', 'boss_shard', 'boss_slam', 'boss_die',
  'explosion', 'thunder', 'drip', 'ui', 'death', 'checkpoint'
];

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length);
}
function padL(s, n) {
  s = String(s);
  return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}
function f(v, d) {
  return (typeof v === 'number' && isFinite(v)) ? v.toFixed(d === undefined ? 4 : d) : String(v);
}

(async () => {
  const browser = await chromium.launch({
    args: ['--autoplay-policy=no-user-gesture-required']
  });
  const context = await browser.newContext();
  const errors = [];
  const url = 'file://' + path.resolve(__dirname, 'harness.html');

  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e && e.message)));
  await page.goto(url);
  await page.waitForFunction(() => !!window.AudioSys && !!window.H);

  /* ---------- 1. behaviour before start() ------------------------ */
  const pre = await page.evaluate(() => window.H.preStartChecks());
  console.log('=== PRE-START BEHAVIOUR ===');
  console.log('  public calls made   : ' + pre.calls.length + ' (none threw: ' + (!pre.threw) + ')');
  if (pre.threw) console.log('  THREW: ' + JSON.stringify(pre.threw));
  console.log('  __audio exists      : ' + pre.identity.exists +
              ' | __audio === AudioSys.api : ' + pre.identity.sameObject);
  console.log('  __audio still null  : ctx=' + pre.stillNull.ctx +
              ' master=' + pre.stillNull.master + ' analyser=' + pre.stillNull.analyser);
  console.log('  tick x10000 (no ctx): ok');

  /* ---------- 2. boot --------------------------------------------- */
  const boot = await page.evaluate(() => window.H.boot());
  console.log('\n=== BOOT ===');
  console.log('  started=' + boot.started + ' ctxState=' + boot.ctxState +
              ' sampleRate=' + boot.sampleRate);
  console.log('  master/analyser assigned: ' + boot.hasMaster + '/' + boot.hasAnalyser +
              ' | __audio identity stable: ' + boot.sameObject);

  const ident = await page.evaluate(() => window.H.identityCheck());
  console.log('  identity after setArea: same object=' + ident.sameObject +
              ' real ctx=' + ident.ctxIsReal + ' gain=' + ident.masterIsGain +
              ' analyser=' + ident.analyserIsAnalyser);

  /* ---------- 3. music per area ----------------------------------- */
  console.log('\n=== MUSIC / AMBIENCE PEAK PER AREA (master tap, linear amplitude) ===');
  console.log('  ' + pad('area', 10) + padL('base', 10) + padL('pre-comp', 10) + padL('OUT', 10) + padL('ok', 6));
  const areaRows = [];
  for (const a of AREAS) {
    const r = await page.evaluate((n) => window.H.measureArea(n, 2.0), a);
    areaRows.push(r);
    console.log('  ' + pad(a, 10) + padL(f(r.base), 10) + padL(f(r.pre), 10) + padL(f(r.peak), 10) +
                padL(r.peak > 0.001 ? 'yes' : 'NO', 6));
  }

  /* ---------- 4. sound effects ------------------------------------- */
  console.log('\n=== SFX PEAK TABLE (music faded out, effect only) ===');
  console.log('  ' + pad('sfx', 18) + padL('base', 10) + padL('pre-comp', 10) + padL('OUT', 10) + padL('delta', 10) + padL('status', 8));
  const sfxRows = await page.evaluate((names) => window.H.measureSfx(names), SFX_NAMES);
  for (const r of sfxRows) {
    console.log('  ' + pad(r.name, 18) + padL(f(r.base), 10) + padL(f(r.pre), 10) + padL(f(r.peak), 10) +
                padL(f(r.delta), 10) + padL(r.silent ? 'SILENT' : 'ok', 8));
  }
  const silent = sfxRows.filter((r) => r.silent);
  const loudest = sfxRows.reduce((a, b) => (b.peak > a.peak ? b : a), sfxRows[0]);
  const clipped = sfxRows.filter((r) => r.peak >= 1.0);
  const musicMax = Math.max.apply(null, areaRows.map((r) => r.peak));
  console.log('  ---');
  console.log('  silent effects : ' + (silent.length ? silent.map((r) => r.name).join(', ') : 'none'));
  console.log('  loudest        : ' + loudest.name + ' peak=' + f(loudest.peak));
  console.log('  clipped (>=1)  : ' + (clipped.length ? clipped.map((r) => r.name + '=' + f(r.peak)).join(', ') : 'none'));
  console.log('  max music peak : ' + f(musicMax) + '  (loudest sfx ' + f(loudest.peak) +
              ' -> music is ' + (loudest.peak / musicMax).toFixed(1) + 'x below the loudest sfx)');

  /* ---------- 5. loops / continuous params -------------------------- */
  const misc = await page.evaluate(() => window.H.miscChecks());
  console.log('\n=== LOOPS / CONTINUOUS PARAMETERS ===');
  console.log('  rain bed peak        : ' + f(misc.rainBed) + '  (after rain off: ' + f(misc.afterRainOff) + ')');
  console.log('  grapple loop peak    : ' + f(misc.grapple) + '  (after off: ' + f(misc.grappleOff) + ')');
  console.log('  waterfall loop peak  : ' + f(misc.waterfall) + '  (after off: ' + f(misc.waterfallOff) + ')');
  console.log('  muted peak           : ' + f(misc.mutedPeak) + ' (isMuted=' + misc.mutedFlag + ')');
  console.log('  unmuted peak         : ' + f(misc.unmutedPeak) + ' (isMuted=' + misc.unmutedFlag + ')');
  console.log('  toggleMute() ->      : ' + JSON.stringify(misc.toggleResult));
  console.log('  params changed peak  : ' + f(misc.afterParams));

  /* ---------- 6. fake-clock stress (fresh page) -------------------- */
  console.log('\n=== FAKE CLOCK STRESS: 3600 ticks x ' + AREAS.length + ' areas ===');
  const page2 = await context.newPage();
  page2.on('console', (m) => { if (m.type() === 'error') errors.push('page2 console.error: ' + m.text()); });
  page2.on('pageerror', (e) => errors.push('page2 pageerror: ' + (e && e.message)));
  await page2.goto(url);
  await page2.waitForFunction(() => !!window.AudioSys && !!window.H);
  const t0 = Date.now();
  await page2.evaluate(() => window.H.boot());
  const stress = await page2.evaluate(
    ([areas, frames]) => window.H.fakeTickStress(areas, frames),
    [AREAS, 3600]
  );
  console.log('  elapsed: ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  for (const r of stress) {
    console.log('  ' + pad(r.area, 10) + padL(r.frames + ' ticks', 14) +
                padL('fake t=' + f(r.fakeTime, 1) + 's', 18) +
                padL(r.error ? 'ERROR ' + r.error : 'ok', 10));
  }

  /* ---------- 6b. determinism (offline render) ----------------------- */
  console.log('\n=== DETERMINISM (offline render, 20 s of canopy, 1200 ticks) ===');
  async function render(seed) {
    const pg = await context.newPage();
    pg.on('console', (m) => { if (m.type() === 'error') errors.push('render console.error: ' + m.text()); });
    pg.on('pageerror', (e) => errors.push('render pageerror: ' + (e && e.message)));
    await pg.goto(url);
    await pg.waitForFunction(() => !!window.AudioSys && !!window.H);
    const r = await pg.evaluate(
      ([fr, sd, ar]) => window.H.offlineRender(fr, sd, ar),
      [1200, seed, 'canopy']
    );
    await pg.close();
    return r;
  }
  const r1 = await render(12345);
  const r2 = await render(12345);
  const r3 = await render(999);
  console.log('  seed 12345 run A : hash=' + r1.hash + ' peak=' + f(r1.peak) + ' rms=' + f(r1.rms, 5));
  console.log('  seed 12345 run B : hash=' + r2.hash + ' peak=' + f(r2.peak));
  console.log('  seed 999   run C : hash=' + r3.hash + ' peak=' + f(r3.peak));
  function envDiff(a, b) {
    if (!a.env || !b.env || a.env.length !== b.env.length) return NaN;
    let m = 0;
    for (let i = 0; i < a.env.length; i++) {
      const d = Math.abs(a.env[i] - b.env[i]);
      if (d > m) m = d;
    }
    return m;
  }
  const same = envDiff(r1, r2) < 1e-4;
  const diff = envDiff(r1, r3) > 0.01;
  const uniq = new Set(r1.chunks).size;
  console.log('  same seed -> identical PCM : ' + same +
              ' (max envelope diff ' + envDiff(r1, r2).toExponential(2) + ')');
  console.log('  different seed -> different : ' + diff +
              ' (max envelope diff ' + envDiff(r1, r3).toFixed(4) + ')');
  console.log('  distinct 4 s chunks         : ' + uniq + '/' + r1.chunks.length + ' (mix keeps evolving)');

  /* ---------- 6c. per-area music differentiation ---------------------- */
  console.log('\n=== PER-AREA MUSIC (offline render, 10 s each, seed 12345) ===');
  const areaRenders = {};
  for (const a of AREAS) {
    const pg = await context.newPage();
    pg.on('pageerror', (e) => errors.push('area render pageerror: ' + (e && e.message)));
    await pg.goto(url);
    await pg.waitForFunction(() => !!window.AudioSys && !!window.H);
    areaRenders[a] = await pg.evaluate(
      ([fr, sd, ar]) => window.H.offlineRender(fr, sd, ar),
      [600, 12345, a]
    );
    await pg.close();
  }
  let areaClashes = 0;
  for (let i = 0; i < AREAS.length; i++) {
    const a = AREAS[i];
    console.log('  ' + pad(a, 10) + padL('hash=' + areaRenders[a].hash, 22) +
                padL('peak=' + f(areaRenders[a].peak), 16) +
                padL('rms=' + f(areaRenders[a].rms, 5), 14));
    for (let j = i + 1; j < AREAS.length; j++) {
      const b = AREAS[j];
      if (envDiff(areaRenders[a], areaRenders[b]) < 1e-3) { areaClashes++; console.log('    !! ' + a + ' sounds like ' + b); }
    }
  }
  console.log('  areas that sound alike: ' + areaClashes + ' (expected 0)');

  /* ---------- 7. unknown area fallback ------------------------------ */
  const fb = await page2.evaluate(() => {
    const A = window.AudioSys;
    A.setArea('does-not-exist');
    return { after: A.setArea('also-bogus') };
  });
  console.log('\n=== FALLBACK ===');
  console.log('  setArea("does-not-exist") -> ' + fb.after + ' (expected canopy)');

  console.log('\n=== CONSOLE / PAGE ERRORS ===');
  console.log(errors.length ? errors.join('\n') : '  none');

  await browser.close();
  const failures = [];
  if (pre.threw) failures.push('pre-start throw');
  if (!boot.started) failures.push('start() failed');
  if (silent.length) failures.push('silent sfx: ' + silent.map((r) => r.name).join(','));
  if (clipped.length) failures.push('clipped sfx');
  if (areaRows.some((r) => !(r.peak > 0.001))) failures.push('silent area music');
  if (errors.length) failures.push('console errors');
  if (!same) failures.push('not deterministic (same seed differs)');
  if (!diff) failures.push('seed has no effect');
  if (areaClashes > 0) failures.push('two areas sound alike');
  console.log('\nRESULT: ' + (failures.length ? 'FAIL -> ' + failures.join(' | ') : 'PASS'));
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error('DRIVER ERROR', e);
  process.exit(2);
});
