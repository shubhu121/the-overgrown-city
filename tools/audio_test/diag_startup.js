/* ------------------------------------------------------------------
   Diagnostic: is there a start-up transient in a live context?
   Boots the engine and samples the post-compressor analyser for the
   first 2.5 s, printing a per-100ms peak envelope.
     node /workspace/tools/audio_test/diag_startup.js
   ------------------------------------------------------------------ */
'use strict';
const path = require('path');
const { chromium } = require('/usr/local/lib/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => console.log('  pageerror: ' + e.message));
  await page.goto('file://' + path.resolve(__dirname, 'harness.html'));
  await page.waitForFunction(() => !!window.AudioSys && !!window.H);

  const out = await page.evaluate(async (AREA) => {
    const A = window.AudioSys;
    A.reseed(12345);
    A.setMuted(false);
    A.setArea('canopy');
    A.start();
    // same sequence as the offline render: switch area immediately after start
    A.setArea(AREA);
    let fr = 0;
    const tk = setInterval(() => { fr++; A.tick(fr); }, 16);
    const an = window.__audio.analyser;
    const buf = new Float32Array(an.fftSize);
    const env = [];
    const t0 = performance.now();
    let next = 0;
    while (performance.now() - t0 < 2500) {
      const el = (performance.now() - t0) / 1000;
      if (el >= next) {
        an.getFloatTimeDomainData(buf);
        let m = 0;
        for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > m) m = v; }
        env.push([Math.round(el * 100) / 100, Math.round(m * 10000) / 10000]);
        next += 0.1;
      }
      await new Promise((r) => setTimeout(r, 4));
    }
    clearInterval(tk);
    return env;
  }, process.argv[2] || 'flooded');

  console.log('live start-up envelope (t, peak):');
  let line = '';
  for (const [t, p] of out) line += t.toFixed(1) + ':' + p.toFixed(3) + '  ';
  console.log('  ' + line);
  const max = out.reduce((a, b) => (b[1] > a[1] ? b : a), out[0]);
  console.log('  max ' + max[1] + ' at t=' + max[0] + 's');
  await browser.close();
})().catch((e) => { console.error('DIAG ERROR', e); process.exit(2); });
