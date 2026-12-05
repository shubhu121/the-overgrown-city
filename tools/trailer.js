// Records the trailer for social media.
//   node tools/trailer.js scene <name|all>   capture 60 fps video segments (resumable, one mp4 per scene)
//   node tools/trailer.js audio              replay every scene in real time and record the game's soundtrack
//   node tools/trailer.js concat             join the scene segments
//   node tools/trailer.js mux                add the soundtrack
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const url = 'file://' + path.resolve(__dirname, '..', 'output', 'the-overgrown-city.html');
const outDir = path.resolve(__dirname, '..', 'media'), segDir = path.join(outDir, 'seg');
const FPS = 60, W = 1920, H = 1080;
const L = (...a) => a.join('\n');

const PRELUDE = L(
  "const g = window.__game; g.start(); game.howto = 0; game.soundHint = 0; g.input(null);",
  "for (let i = 0; i < 40; i++) stepSim(); game.wipe = null; game.msg = null;",
  "window.T = {};",
  "window.ent = (type, id) => game.ents.find(e => e.type === type && rooms[e.room].id === id && !e.dead);",
);

// Each scene: setup runs once, ctrl runs before every simulation step. Captions are video overlays only.
const SCENES = [
  { name: 'title', frames: 140, ov: 'title',
    setup: "game.tod.phase = 0; game.tod.clock = 0; game.rain.on = true; game.rain.v = 0.85; game.rain.timer = 99999; g.teleport('R01', 16, 14);",
    ctrl: "g.input([]);" },
  { name: 'canopy', frames: 230, cap: 'CANOPY LANDING  -  DAY',
    setup: "game.rain.on = false; game.rain.v = 0; g.teleport('R01', 16, 14); game.demoI = 0; game.demoWait = 0; const sh = ent('shrine', 'R01'); sh.lit = true; game.checkpoint = { x: sh.x, y: sh.y, room: sh.room };",
    ctrl: "const a = autopilot(game.player); g.input(Object.keys(a).filter(k => a[k]));" },
  { name: 'dusk', frames: 250, cap: 'VINE TERRACE  -  DUSK',
    setup: "game.tod.phase = 1; game.tod.clock = 0; g.teleport('R02', 3, 11); game.demoI = 7; game.demoWait = 0;",
    ctrl: "const a = autopilot(game.player); g.input(Object.keys(a).filter(k => a[k]));" },
  { name: 'night', frames: 210, cap: 'NIGHT  -  RAIN',
    setup: "game.tod.phase = 2; game.tod.clock = 0; game.rain.on = true; game.rain.v = 1; game.rain.timer = 99999; g.teleport('R02', 52, 7); T.snake = ent('snake', 'R02');",
    ctrl: L(
      "const p = game.player, s = T.snake; let k = ['left'];",
      "if (s && s.ax - p.x > -30 && s.ax - p.x < -18 && p.strikeCd === 0 && !input.strike) k.push('strike');",
      "if (game.frame % 80 === 34) { game.flashT = 14; game.thunderT = 24; }",
      "g.input(k);") },
  { name: 'tunnels', frames: 210, cap: 'ROOT TUNNELS', capY: 150,
    setup: "game.rain.on = false; game.rain.v = 0; game.tod.phase = 0; game.tod.clock = 0; g.teleport('R06', 9, 12); T.ph = 0;",
    ctrl: L(
      "const p = game.player; let k = ['left'];",
      "if (T.ph === 0) { if (p.x < 94) T.ph = 1; }",
      "else if (T.ph === 1) { if (tileAt(4, 66) !== 10) T.ph = 2; else if (p.strikeCd === 0 && !input.strike) k.push('strike'); }",
      "g.input(k);") },
  { name: 'flooded', frames: 270, cap: 'FLOODED HALLS',
    setup: "g.teleport('R08', 13, 14); T.ph = 0; T.lv = ent('lever', 'R08');",
    ctrl: L(
      "const p = game.player, lv = T.lv; let k = [];",
      "const b = ent('beetle', 'R08');",
      "if (T.ph === 0) {",
      "  k = ['right'];",
      "  if (p.onGround && (p.hitWall || !groundAt(p.x + 5, p.y, 2, 2, false))) k.push('jump');",
      "  if (!p.onGround && p.vy < 0) k.push('jump');",
      "  if (p.x > lv.x - 12 && p.onGround && p.y < 1270) T.ph = 1;",
      "} else if (T.ph === 1) {",
      "  if (lv.on) T.ph = 2; else if (p.strikeCd === 0 && !input.strike) k = ['right', 'strike']; else k = ['right'];",
      "} else k = p.x < lv.x + 70 ? ['right'] : [];",
      "if (b && Math.abs(b.x - p.x) < 26 && p.strikeCd === 0 && !input.strike && T.ph === 0) k.push('strike');",
      "g.input(k);") },
  { name: 'grapple', frames: 160, cap: 'RELIC  -  GRAPPLE',
    setup: "g.give('grapple'); g.teleport('R02', 83, 7); T.ph = 0; T.y0 = game.player.y;",
    ctrl: L(
      "const p = game.player; let k = [];",
      "if (T.ph === 0) { k = ['jump', 'up']; if (p.vy > -1.0 && p.y < T.y0 - 26) { k.push('grapple'); T.ph = 1; } }",
      "else if (T.ph === 1) { k = ['up']; if (p.state === 'swing') T.ph = 2; }",
      "else if (T.ph === 2) { k = ['up', 'right']; if (p.rope <= 27 && p.x > 2236) { k = ['grapple']; T.ph = 3; } }",
      "else k = p.x > 2290 ? ['left'] : ['right'];",
      "g.input(k);") },
  { name: 'swing', frames: 180, cap: 'SWING ACROSS',
    setup: "g.give('grapple'); g.teleport('R07', 23, 12); T.ph = 0;",
    ctrl: L(
      "const p = game.player; let k = [];",
      "if (T.ph === 0) { k = ['right']; if (!groundAt(p.x + 5, p.y, 2, 2, false)) { k.push('jump'); T.ph = 1; } }",
      "else if (T.ph === 1) { k = ['right', 'jump']; if (p.vy > -0.6) { k.push('grapple'); T.ph = 2; } }",
      "else if (T.ph === 2) { k = ['right']; if (p.state === 'swing') T.ph = 3; }",
      "else if (T.ph === 3) { k = ['right']; if (p.vx > 0 && p.vy < -0.2 && p.x > p.anchor.x + 34) { k = ['grapple']; T.ph = 4; } }",
      "else k = p.x > 1500 ? ['left'] : ['right'];",
      "g.input(k);") },
  { name: 'boss', frames: 350, cap: 'GEODE WARDEN',
    setup: "g.teleport('R12', 16, 13); const b = ent('boss', 'R12'); b.hp = 6; const p = game.player; p.maxHp = 9; p.hp = 9;",
    ctrl: L(
      "const p = game.player, b = ent('boss', 'R12'); let k = [];",
      "if (b) { const dx = b.x - p.x; k = [dx > 0 ? 'right' : 'left']; if (Math.abs(dx) < 34 && p.strikeCd === 0 && !input.strike) k.push('strike'); }",
      "g.input(k);") },
  { name: 'temple', frames: 230, cap: 'SUNKEN TEMPLE',
    setup: "g.teleport('R16', 34, 14); const p = game.player; p.maxHp = 8; p.hp = 8; T.st = ent('statue', 'R16');",
    ctrl: L(
      "const p = game.player, s = T.st && !T.st.dead ? T.st : null; let k = [];",
      "if (s) { const dx = s.x - p.x; k = [dx > 0 ? 'right' : 'left']; if (Math.abs(dx) < 30 && p.strikeCd === 0 && !input.strike) k.push('strike'); }",
      "g.input(k);") },
  { name: 'relic', frames: 210, cap: 'THE RELIC', capY: 150,
    setup: "g.teleport('R15', 8, 14); const p = game.player; p.hp = p.maxHp;",
    ctrl: L(
      "const p = game.player; let k = ['right'];",
      "if (p.onGround && p.hitWall) k.push('jump');",
      "if (!p.onGround && p.vy < 0) k.push('jump');",
      "g.input(k);") },
  { name: 'exit', frames: 180, cap: 'OUT OF THE SANCTUM',
    setup: "g.give('grapple'); game.msg = null; g.teleport('R15', 48, 14); T.ph = 0; T.y0 = game.player.y;",
    ctrl: L(
      "const p = game.player; let k = [];",
      "if (T.ph === 0) { k = ['jump', 'up']; if (p.vy > -1.0 && p.y < T.y0 - 26) { k.push('grapple'); T.ph = 1; } }",
      "else if (T.ph === 1) { k = ['up']; if (p.state === 'swing') T.ph = 2; }",
      "else if (T.ph === 2) { k = ['up', 'right']; if (p.rope <= 27 && p.x > 1240) { k = ['grapple']; T.ph = 3; } }",
      "else k = p.x > 1300 ? ['left'] : ['right'];",
      "g.input(k);") },
  { name: 'map', frames: 110, cap: 'MAP',
    setup: "game.explored.fill(1); game.msg = null; T.opened = 0;",
    ctrl: "if (!T.opened) { g.input(['map']); T.opened = 1; } else g.input([]);" },
  { name: 'end', frames: 190, ov: 'end',
    setup: "game.mapOpen = false; game.tod.phase = 2; game.tod.clock = 0; game.rain.on = false; game.rain.v = 0; g.teleport('R01', 16, 14);",
    ctrl: "g.input([]);" },
];

// In-page compositor: the game canvas at x4 plus pixel-font overlays and Bayer wipes, returned as a PNG data URL.
const COMPOSITOR = L(
  "(function () {",
  "  const c = document.createElement('canvas'); c.width = " + W + "; c.height = " + H + ";",
  "  const x = c.getContext('2d'); x.imageSmoothingEnabled = false;",
  "  const ov = document.createElement('canvas'); ov.width = 480; ov.height = 270;",
  "  const ox = ov.getContext('2d'), od = ox.createImageData(480, 270);",
  "  function dither(level, y0, y1) {",
  "    for (let y = y0; y < y1; y++) for (let xx = 0; xx < 480; xx++) {",
  "      if (BAYER4[(xx & 3) | ((y & 3) << 2)] < level) { const i = (y * 480 + xx) * 4; od.data[i] = 13; od.data[i + 1] = 16; od.data[i + 2] = 33; od.data[i + 3] = 255; }",
  "    }",
  "  }",
  "  function text(s, px, py, sc, col, sh) {",
  "    s = String(s).toUpperCase();",
  "    for (let pass = sh ? 0 : 1; pass < 2; pass++) {",
  "      x.fillStyle = pass === 0 ? sh : col;",
  "      let cx = px;",
  "      for (let i = 0; i < s.length; i++, cx += 5 * sc) {",
  "        const g = FONT_SRC[s[i]] || FONT_SRC['?'];",
  "        for (let r = 0; r < 5; r++) for (let q = 0; q < 4; q++) if (g[r * 4 + q] === '1') x.fillRect(cx + q * sc + (pass === 0 ? sc : 0), py + r * sc + (pass === 0 ? sc : 0), sc, sc);",
  "      }",
  "    }",
  "  }",
  "  const tw = (s, sc) => s.length * 5 * sc - sc;",
  "  window.__cap = function (spec) {",
  "    x.drawImage(document.getElementById('game'), 0, 0, " + W + ", " + H + ");",
  "    od.data.fill(0);",
  "    const f = spec.f, n = spec.n, cream = '#f0e3c0', gold = '#f8c860', dim = '#b3a596', shadow = '#0d1021';",
  "    if (spec.ov === 'title' || spec.ov === 'end') {",
  "      const a = Math.min(1, f / 18);",
  "      dither(Math.round(13 * a), 86, 186);",
  "      x.drawImage(ov, 0, 0, " + W + ", " + H + ");",
  "      if (f >= 16) { const t = 'THE OVERGROWN CITY'; text(t, (" + W + " - tw(t, 12)) / 2, 410, 12, cream, shadow); }",
  "      if (f >= 44) {",
  "        const s = spec.ov === 'title' ? 'A METROIDVANIA SLICE IN PROCEDURAL PIXEL ART' : 'OPEN SOURCE  -  PLAY IT IN YOUR BROWSER';",
  "        text(s, (" + W + " - tw(s, 6)) / 2, 510, 6, gold, shadow);",
  "      }",
  "      if (f >= 70) {",
  "        const s = spec.ov === 'title' ? '20 ROOMS  -  GRAPPLE  -  DOUBLE JUMP  -  ONE BOSS' : 'GITHUB.COM/SHUBHU121/THE-OVERGROWN-CITY';",
  "        text(s, (" + W + " - tw(s, 5)) / 2, 572, 5, dim, shadow);",
  "      }",
  "    } else if (spec.cap) {",
  "      const a = Math.min(1, f / 10), sc = 8, w = tw(spec.cap, sc), cy = spec.capY || 62;",
  "      dither(Math.round(12 * a), Math.round(cy / 4) - 6, Math.round(cy / 4) + 11);",
  "      x.drawImage(ov, 0, 0, " + W + ", " + H + ");",
  "      if (f >= 4) text(spec.cap, (" + W + " - w) / 2, cy, sc, cream, shadow);",
  "    }",
  "    const wl = f < 8 ? 16 - f * 2 : (f >= n - 6 ? (f - (n - 6)) * 3 : 0);",
  "    if (wl > 0) { od.data.fill(0); dither(wl, 0, 270); x.drawImage(ov, 0, 0, " + W + ", " + H + "); }",
  "    return c.toDataURL('image/png');",
  "  };",
  "})();",
);

async function recordScene(sc) {
  const seg = path.join(segDir, sc.name + '.mp4');
  if (fs.existsSync(seg)) { console.log('skip', sc.name); return; }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  await page.goto(url + '?manual=1&seed=1');
  await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
  await page.evaluate(PRELUDE);
  await page.evaluate(COMPOSITOR);
  const tmp = seg + '.part.mp4';
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.2',
    '-r', String(FPS), '-movflags', '+faststart', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', code => code === 0 ? res() : rej(new Error('ffmpeg exit ' + code))));
  const t0 = Date.now();
  await page.evaluate(s => (0, eval)('(function(g){' + s.setup + '})')(window.__game), sc);
  for (let f = 0; f < sc.frames; f++) {
    const data = await page.evaluate(([sc, f]) => {
      (0, eval)('(function(g){' + sc.ctrl + '})')(window.__game);
      stepSim(); render();
      return window.__cap({ f: f, n: sc.frames, cap: sc.cap || '', ov: sc.ov || '', capY: sc.capY || 0 });
    }, [sc, f]);
    const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
    if (sc.name === 'title' && f === 60) fs.writeFileSync(path.join(outDir, 'poster.png'), buf);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
  await browser.close();
  fs.renameSync(tmp, seg);
  console.log('scene', sc.name, sc.frames, 'frames', ((Date.now() - t0) / 1000).toFixed(0) + 's');
  if (errs.length) console.log(errs.slice(0, 8).join('\n'));
}

async function passAudio() {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errs = [];
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  await page.goto(url + '?manual=1&seed=1');
  await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
  const total = SCENES.reduce((a, s) => a + s.frames, 0);
  const b64 = await page.evaluate(async ([scenes, prelude, fps]) => {
    (0, eval)(prelude);
    AudioSys.start(); AudioSys.resume();
    await new Promise(r => setTimeout(r, 200));
    const ctx = window.__audio.ctx, dest = ctx.createMediaStreamDestination();
    window.__audio.analyser.connect(dest);
    const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = res; });
    rec.start(250);
    const g = window.__game, total = scenes.reduce((a, s) => a + s.frames, 0);
    const setup = s => (0, eval)('(function(g){' + s.setup + '})')(g);
    let si = 0, fi = 0, n = 0;
    const t0 = performance.now();
    setup(scenes[0]);
    await new Promise(resolve => {
      const loop = () => {
        const now = performance.now();
        let guard = 0;
        while (n < total && now - t0 >= n * 1000 / fps && guard++ < 6) {
          const sc = scenes[si];
          (0, eval)('(function(g){' + sc.ctrl + '})')(g);
          stepSim(); n++; fi++;
          if (fi >= sc.frames) { fi = 0; si++; if (si < scenes.length) setup(scenes[si]); }
        }
        if (n < total) requestAnimationFrame(loop); else resolve();
      };
      requestAnimationFrame(loop);
    });
    const elapsed = performance.now() - t0;
    rec.stop(); await stopped;
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { b64: btoa(s), frames: n, elapsed: elapsed, bytes: buf.length, state: ctx.state };
  }, [SCENES, PRELUDE, FPS]);
  fs.writeFileSync(path.join(outDir, 'trailer-audio.webm'), Buffer.from(b64.b64, 'base64'));
  console.log('audio pass done:', JSON.stringify({ frames: b64.frames, expected: total, simSeconds: (b64.elapsed / 1000).toFixed(2), videoSeconds: (total / FPS).toFixed(2), bytes: b64.bytes, ctx: b64.state }));
  await browser.close();
  if (errs.length) console.log(errs.slice(0, 8).join('\n'));
}

function concat() {
  const list = path.join(segDir, 'list.txt');
  fs.writeFileSync(list, SCENES.map(s => "file '" + path.join(segDir, s.name + '.mp4') + "'").join('\n') + '\n');
  const o = path.join(outDir, 'trailer-silent.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', o], { stdio: 'inherit' });
  const info = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_name,width,height,r_frame_rate,pix_fmt', '-of', 'default=nw=1', o]).toString();
  console.log(info);
}
function mux() {
  const v = path.join(outDir, 'trailer-silent.mp4'), a = path.join(outDir, 'trailer-audio.webm'), o = path.join(outDir, 'trailer.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', v, '-i', a, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', o], { stdio: 'inherit' });
  const info = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate,pix_fmt,channels,sample_rate', '-of', 'default=nw=1', o]).toString();
  console.log(info);
}

(async () => {
  fs.mkdirSync(segDir, { recursive: true });
  const what = process.argv[2] || 'all', arg = process.argv[3] || 'all';
  if (what === 'scene') { for (const sc of SCENES) if (arg === 'all' || arg.split(',').includes(sc.name)) await recordScene(sc); }
  if (what === 'audio') await passAudio();
  if (what === 'concat') concat();
  if (what === 'mux') mux();
  if (what === 'all') { for (const sc of SCENES) await recordScene(sc); concat(); await passAudio(); mux(); }
})();
