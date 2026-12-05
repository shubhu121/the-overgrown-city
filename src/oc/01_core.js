'use strict';
// ============================================================================
// THE OVERGROWN CITY — core: constants, seeded RNG, palette + time-of-day LUT,
// software framebuffer (480x270, one art pixel = one canvas pixel), pixel
// primitives and the tiny pixel font.
// ============================================================================

// ---- base resolution / grid -------------------------------------------------
const W = 480, H = 270;          // base resolution; scaled to the window by whole numbers only
const TS = 15;                   // tile size in px
const CW = 32, CH = 18;          // tiles per screen (32*15 = 480, 18*15 = 270)

// ---- MOVEMENT NUMBERS (pixels and frames at the fixed 60 Hz step) ------------
const MOVE = {
  RUN_SPEED: 1.6,                // px / frame on the ground and in the air
  GROUND_ACCEL: 0.32, GROUND_DECEL: 0.40, AIR_ACCEL: 0.20, AIR_DECEL: 0.06,
  GRAVITY: 0.22,                 // px / frame^2 (screen y grows downward)
  JUMP_VEL: 4.2,                 // launch speed -> 40 px high
  JUMP_CUT: 0.45,                // releasing jump early scales the upward speed by this
  MAX_FALL: 4.6,
  COYOTE: 6, JUMP_BUFFER: 6,     // frames
  LEDGE_NUDGE: 4, STEP_UP: 6,    // px: airborne corner assist / walking up stairs
  WALL_SLIDE_SPEED: 1.1, WALL_JUMP_VX: 2.4, WALL_JUMP_VY: 3.6, WALL_JUMP_LOCK: 9,
  DOUBLE_JUMP_VEL: 3.8,          // second jump -> +33 px
  CLIMB_SPEED: 1.0, CLIMB_SIDE: 0.6,
  GRAPPLE_RANGE: 105, GRAPPLE_SPEED: 7, GRAPPLE_MIN_LEN: 18, GRAPPLE_REEL: 1.2,
  GRAPPLE_SWING_ACCEL: 0.07, GRAPPLE_RELEASE_JUMP: 3.2, GRAPPLE_BOOST: 1.08, GRAPPLE_COOLDOWN: 8,
  STRIKE_FRAMES: 14, STRIKE_ACTIVE: 6, STRIKE_COOLDOWN: 10, STRIKE_REACH: 20, STRIKE_DAMAGE: 1,
  WATER_SLOW: 0.72, WATER_JUMP: 0.85, SWIM_SINK: 1.1, SWIM_DEPTH: 16,
  PLAYER_W: 8, PLAYER_H: 20,     // collision box (sprite is ~24 px tall)
  HEALTH_START: 5,
};
const ENEMY = {
  BEETLE_SPEED: 0.5, BEETLE_CHARGE: 1.1, BEETLE_HP: 2,
  BAT_SPEED: 0.9, BAT_HP: 1, BAT_WAKE: 78,
  SNAKE_LUNGE: 2.6, SNAKE_HP: 2, SNAKE_WAKE: 46, SNAKE_LEN: 18,
  STATUE_WALK: 0.45, STATUE_HP: 6, STATUE_WAKE_DIST: 50, STATUE_THROW_EVERY: 150,
  BOSS_WALK: 0.7, BOSS_CHARGE: 2.6, BOSS_HP: 22, BOSS_W: 44, BOSS_H: 30,
};
const PROJ = { SHARD_SPEED: 2.2, ROCK_SPEED: 2.0, SPIKE_WAVE_SPEED: 2.4 };
const FX = {
  HIT_FREEZE: 5, KILL_FREEZE: 9, FLASH_FRAMES: 2,
  KNOCKBACK_PX: 12, KNOCKBACK_FRAMES: 8,
  SHAKE_PX: 3, SHAKE_FRAMES: 10, BIG_SHAKE_PX: 6, BIG_SHAKE_FRAMES: 18,
  INVULN_FRAMES: 60,
};
const SIM_HZ = 60;

// ---- seeded random ----------------------------------------------------------
const URLP = (typeof location !== 'undefined') ? new URLSearchParams(location.search) : new URLSearchParams('');
const SEED = ((parseInt(URLP.get('seed') || '1', 10) || 1) >>> 0);
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);                 // simulation stream (gameplay)
const vrng = mulberry32(SEED * 7919 + 13);    // visual-only stream (particles, flicker)
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {                    // value noise, 0..1
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct) {
  let a = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < (oct || 3); i++) { a += vnoise(x * f, y * f, s + i * 17) * amp; n += amp; amp *= 0.5; f *= 2; }
  return a / n;
}

// ---- palette (40 colours; ramps shift warm in highlights, cool in shadows) ---
const C = {
  INK: 0, INK2: 1, NAVY: 2, STEEL: 3, SKY: 4, PALE: 5, MIST: 6, WHITE: 7,
  JUNG0: 8, JUNG1: 9, JUNG2: 10, JUNG3: 11, JUNG4: 12, JUNG5: 13, JUNG6: 14,
  STONE0: 15, STONE1: 16, STONE2: 17, STONE3: 18, STONE4: 19, STONE5: 20, STONE6: 21,
  BARK0: 22, BARK1: 23, BARK2: 24, BARK3: 25, BARK4: 26,
  RED: 27, ORANGE: 28, YELLOW: 29, CRYS0: 30, CRYS1: 31, CRYS2: 32,
  TEAL0: 33, TEAL1: 34, PINK: 35, PINKL: 36, KHAKI: 37, WIN: 38, FLASH: 39, HALO: 40,
};
const PAL_HEX = [
  '#0d1021', '#1a1f3a', '#27365c', '#3d5a80', '#6d93b8', '#a8c8d8', '#dfeae0', '#f4f1de',   // sky / mist
  '#0f2a2a', '#17423a', '#23604a', '#3a8252', '#62a65a', '#9cc85e', '#d4e07a',               // jungle
  '#2b2433', '#453a4a', '#64576a', '#8a7b86', '#b3a596', '#d9c9a8', '#f0e3c0',               // stone
  '#3a1f1c', '#5e3226', '#8a4e32', '#b97a45', '#e0a85c',                                     // bark / earth
  '#b3312f', '#e8683c', '#f8c860',                                                           // fire
  '#5a2d6e', '#9a55b5', '#e09cf0',                                                           // crystal
  '#2f8f9a', '#57c4c0', '#c94f7c', '#f2a6b8', '#7a6a4f',                                     // water / relic / moss-brown
  '#35505a',                                                                                 // window glass
  '#ffffff',                                                                                 // hit flash
  '#64576a',                                                                                 // window halo (hidden by day)
];
const NC = PAL_HEX.length;

function hex3(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function lum3(c) { return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
function sstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function tone(c, sh, li, amt, gain, sat) {
  const t = sstep(0.06, 0.82, lum3(c));
  let o = mix3(c, mix3(sh, li, t), amt);
  const g = lum3(o) * 255;
  o = mix3([g, g, g], o, sat);
  return [Math.min(255, Math.max(0, o[0] * gain)), Math.min(255, Math.max(0, o[1] * gain)), Math.min(255, Math.max(0, o[2] * gain))];
}
function pack3(c) { return (0xff000000 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0; }
function unpack3(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255]; }

// Palette lookup table: one column per palette colour, one row per time of day.
const LUT_ROWS = (function () {
  const day = PAL_HEX.map(hex3);
  const dusk = day.map(c => tone(c, hex3('#3a2456'), hex3('#ff9a52'), 0.44, 0.96, 1.12));
  const night = day.map(c => tone(c, hex3('#0a0f2e'), hex3('#3d5f9e'), 0.60, 0.66, 0.86));
  const dawn = day.map(c => tone(c, hex3('#45488c'), hex3('#ffb9c4'), 0.40, 1.0, 1.02));
  const storm = day.map(c => tone(c, hex3('#5a6a9a'), hex3('#ffffff'), 0.5, 1.25, 0.7));
  const set = (row, i, hex) => { row[i] = hex3(hex); };
  // emissive colours keep glowing; windows turn warm yellow as the lamps come on
  for (const r of [dusk, night, dawn]) {
    set(r, C.RED, r === night ? '#8f2c3c' : r === dusk ? '#d8433a' : '#c04048');
    set(r, C.ORANGE, r === night ? '#d0603a' : r === dusk ? '#ff8a48' : '#f07a4c');
    set(r, C.YELLOW, r === night ? '#ffd070' : r === dusk ? '#ffd27a' : '#ffd890');
    set(r, C.CRYS0, r === night ? '#5c2f7c' : r === dusk ? '#6a3480' : '#64327c');
    set(r, C.CRYS1, r === night ? '#a45cc6' : r === dusk ? '#b060b8' : '#a45cc0');
    set(r, C.CRYS2, r === night ? '#e8a8f8' : r === dusk ? '#f4b0e8' : '#ecb0f4');
    set(r, C.TEAL0, r === night ? '#2c8a9c' : r === dusk ? '#3a8a94' : '#348a9c');
    set(r, C.TEAL1, r === night ? '#66d8d0' : r === dusk ? '#7cd4bc' : '#70d0cc');
    set(r, C.PINK, r === night ? '#b84a7c' : r === dusk ? '#d8586c' : '#d05a84');
    set(r, C.PINKL, r === night ? '#f0a8c0' : r === dusk ? '#ffb4a8' : '#ffbcc8');
  }
  set(dusk, C.WIN, '#f0a850'); set(night, C.WIN, '#ffd866'); set(dawn, C.WIN, '#c8a070');
  set(dusk, C.HALO, '#a8704a'); set(night, C.HALO, '#a8783a'); set(dawn, C.HALO, '#8a6a70');
  set(dusk, C.FLASH, '#ffffff'); set(night, C.FLASH, '#ffffff'); set(dawn, C.FLASH, '#ffffff'); set(storm, C.FLASH, '#ffffff');
  return [day, dusk, night, dawn, storm];
})();
const TOD = { DAY: 0, DUSK: 1, NIGHT: 2, DAWN: 3 };
const TOD_NAMES = ['day', 'dusk', 'night', 'dawn'];
const litWarm = LUT_ROWS[0].map(c => tone(c, hex3('#5a2a2a'), hex3('#ffdca0'), 0.34, 1.06, 1.0));
const litCrystal = LUT_ROWS[0].map(c => tone(c, hex3('#4a2a7a'), hex3('#f4c8ff'), 0.40, 1.12, 1.05));
const litTeal = LUT_ROWS[0].map(c => tone(c, hex3('#1f5a66'), hex3('#c8fff0'), 0.40, 1.12, 1.0));
const EMISSIVE = new Uint8Array(NC);
[C.RED, C.ORANGE, C.YELLOW, C.CRYS0, C.CRYS1, C.CRYS2, C.TEAL0, C.TEAL1, C.PINK, C.PINKL, C.WIN, C.FLASH].forEach(i => { EMISSIVE[i] = 1; });
for (const row of [litWarm, litCrystal, litTeal]) {
  for (let i = 0; i < NC; i++) if (EMISSIVE[i]) row[i] = LUT_ROWS[0][i];
}

const lutDark = new Uint32Array(NC);        // current time-of-day colour for each palette index
const lutL = new Uint32Array(NC * 10);      // lamp-lit colours: [kind*3 + level][index], kind 0 warm 1 crystal 2 teal
const todState = { phase: 0, blend: 0, flash: 0, interior: 0 };
function setLUT(phase, blend, flash, interior) {
  const a = LUT_ROWS[phase & 3], b = LUT_ROWS[(phase + 1) & 3];
  const base = LUT_ROWS[0];
  const it = interior || 0;
  for (let i = 0; i < NC; i++) {
    let c = mix3(a[i], b[i], blend);
    if (it > 0 && !EMISSIVE[i]) c = mix3(c, base[i], it);            // deep rooms keep a little daylight readability
    if (flash > 0) c = mix3(c, LUT_ROWS[4][i], flash);
    lutDark[i] = pack3(c);
    for (let k = 0; k < 3; k++) {
      const src = k === 0 ? litWarm : k === 1 ? litCrystal : litTeal;
      let lc = mix3(a[i], b[i], blend);
      if (it > 0) lc = mix3(lc, base[i], it * 0.5);
      if (flash > 0) lc = mix3(lc, LUT_ROWS[4][i], flash * 0.5);
      if (!EMISSIVE[i]) lc = mix3(lc, src[i], 0.72);
      for (let l = 1; l <= 3; l++) lutL[(k * 3 + l) * NC + i] = pack3(mix3(c, lc, l / 3));
    }
  }
}
setLUT(0, 0, 0, 0);

// ---- software framebuffer ---------------------------------------------------
const fb = new Uint32Array(W * H);          // packed RGBA, one entry per art pixel
const lb = new Uint8Array(W * H);           // light map: 0 none, 1-3 warm, 4-6 crystal, 7-9 teal
const BAYER4 = new Uint8Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
function bayer(x, y) { return BAYER4[(x & 3) | ((y & 3) << 2)]; }

let canvas = null, ctx2d = null, imgData = null, img32 = null, viewScale = 1;
function initCanvas() {
  canvas = document.getElementById('game');
  canvas.width = W; canvas.height = H;
  ctx2d = canvas.getContext('2d', { alpha: false });
  ctx2d.imageSmoothingEnabled = false;
  imgData = ctx2d.createImageData(W, H);
  img32 = new Uint32Array(imgData.data.buffer);
  resizeView();
  window.addEventListener('resize', resizeView);
}
function resizeView() {
  const dpr = window.devicePixelRatio || 1;
  const k = Math.max(1, Math.floor(Math.min(window.innerWidth * dpr / W, window.innerHeight * dpr / H)));
  viewScale = k;
  canvas.style.width = (W * k / dpr) + 'px';
  canvas.style.height = (H * k / dpr) + 'px';
}
function present() {
  img32.set(fb);
  ctx2d.putImageData(imgData, 0, 0);
}

// ---- pixel primitives (everything snaps to the whole-pixel grid) -------------
function px(x, y, c) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const p = y * W + x, L = lb[p];
  fb[p] = L ? lutL[L * NC + c] : lutDark[c];
}
function rect(x, y, w, h, c) {
  x = Math.floor(x); y = Math.floor(y); w = Math.floor(w); h = Math.floor(h);
  let x1 = x + w, y1 = y + h;
  if (x < 0) x = 0; if (y < 0) y = 0; if (x1 > W) x1 = W; if (y1 > H) y1 = H;
  if (x >= x1 || y >= y1) return;
  const col = lutDark[c];
  for (let yy = y; yy < y1; yy++) {
    let p = yy * W + x;
    for (let xx = x; xx < x1; xx++, p++) { const L = lb[p]; fb[p] = L ? lutL[L * NC + c] : col; }
  }
}
function drect(x, y, w, h, c, level) {       // ordered-dither fill: level 0..16
  x = Math.floor(x); y = Math.floor(y); w = Math.floor(w); h = Math.floor(h);
  for (let yy = y; yy < y + h; yy++) {
    if (yy < 0 || yy >= H) continue;
    for (let xx = x; xx < x + w; xx++) {
      if (xx < 0 || xx >= W) continue;
      if (BAYER4[(xx & 3) | ((yy & 3) << 2)] < level) px(xx, yy, c);
    }
  }
}
function hline(x, y, w, c) { rect(x, y, w, 1, c); }
function vline(x, y, h, c) { rect(x, y, 1, h, c); }
function line(x0, y0, x1, y1, c) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  for (let i = 0; i < 2000; i++) {
    px(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
}
function disc(cx, cy, r, c) {
  cx = Math.round(cx); cy = Math.round(cy);
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt(r * r - y * y + 0.25));
    rect(cx - w, cy + y, w * 2 + 1, 1, c);
  }
}
function ring(cx, cy, r, c) {
  cx = Math.round(cx); cy = Math.round(cy);
  let x = r, y = 0, e = 1 - r;
  while (x >= y) {
    px(cx + x, cy + y, c); px(cx - x, cy + y, c); px(cx + x, cy - y, c); px(cx - x, cy - y, c);
    px(cx + y, cy + x, c); px(cx - y, cy + x, c); px(cx + y, cy - x, c); px(cx - y, cy - x, c);
    y++;
    if (e < 0) e += 2 * y + 1; else { x--; e += 2 * (y - x) + 1; }
  }
}

// sprites: {w, h, d: Uint8Array} indexed by palette colour, 255 = transparent
function mkSprite(w, h) { const s = { w, h, d: new Uint8Array(w * h).fill(255) }; return s; }
function sset(s, x, y, c) { if (x >= 0 && y >= 0 && x < s.w && y < s.h) s.d[y * s.w + x] = c; }
function sget(s, x, y) { return (x < 0 || y < 0 || x >= s.w || y >= s.h) ? 255 : s.d[y * s.w + x]; }
function srect(s, x, y, w, h, c) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) sset(s, i, j, c); }
// sprite from ASCII rows; legend maps chars to palette indices ('.' = transparent)
function spriteFromRows(rows, legend) {
  const h = rows.length, w = rows[0].length, s = mkSprite(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y][x]; s.d[y * w + x] = ch === '.' || ch === ' ' ? 255 : legend[ch];
  }
  return s;
}
function spr(s, x, y) {
  x = Math.round(x); y = Math.round(y);
  const sw = s.w, sh = s.h, d = s.d;
  let sx0 = 0, sy0 = 0, sx1 = sw, sy1 = sh;
  if (x < 0) sx0 = -x; if (y < 0) sy0 = -y; if (x + sw > W) sx1 = W - x; if (y + sh > H) sy1 = H - y;
  if (sx0 >= sx1 || sy0 >= sy1) return;
  for (let yy = sy0; yy < sy1; yy++) {
    let p = (y + yy) * W + x + sx0, q = yy * sw + sx0;
    for (let xx = sx0; xx < sx1; xx++, p++, q++) {
      const c = d[q];
      if (c === 255) continue;
      const L = lb[p]; fb[p] = L ? lutL[L * NC + c] : lutDark[c];
    }
  }
}
function sprF(s, x, y, flip) {
  if (!flip) { spr(s, x, y); return; }
  x = Math.round(x); y = Math.round(y);
  const sw = s.w, sh = s.h, d = s.d;
  for (let yy = 0; yy < sh; yy++) {
    const py = y + yy; if (py < 0 || py >= H) continue;
    for (let xx = 0; xx < sw; xx++) {
      const c = d[yy * sw + (sw - 1 - xx)];
      if (c === 255) continue;
      const pxx = x + xx; if (pxx < 0 || pxx >= W) continue;
      const p = py * W + pxx, L = lb[p]; fb[p] = L ? lutL[L * NC + c] : lutDark[c];
    }
  }
}
function sprC(s, x, y, c, flip) {            // draw a sprite as a flat colour (hit flash / silhouettes)
  x = Math.round(x); y = Math.round(y);
  const sw = s.w, sh = s.h, d = s.d;
  for (let yy = 0; yy < sh; yy++) {
    const py = y + yy; if (py < 0 || py >= H) continue;
    for (let xx = 0; xx < sw; xx++) {
      if (d[yy * sw + (flip ? sw - 1 - xx : xx)] === 255) continue;
      const pxx = x + xx; if (pxx < 0 || pxx >= W) continue;
      const p = py * W + pxx; fb[p] = lutDark[c];
    }
  }
}
// hazed blit for parallax layers: each row blends toward that row's sky colour
function sprHaze(s, x, y, tab) {
  x = Math.round(x); y = Math.round(y);
  const sw = s.w, sh = s.h, d = s.d;
  let sx0 = 0, sy0 = 0, sx1 = sw, sy1 = sh;
  if (x < 0) sx0 = -x; if (y < 0) sy0 = -y; if (x + sw > W) sx1 = W - x; if (y + sh > H) sy1 = H - y;
  if (sx0 >= sx1 || sy0 >= sy1) return;
  for (let yy = sy0; yy < sy1; yy++) {
    const row = (y + yy) * NC, base = (y + yy) * W + x;
    let p = base + sx0, q = yy * sw + sx0;
    for (let xx = sx0; xx < sx1; xx++, p++, q++) {
      const c = d[q];
      if (c !== 255) fb[p] = tab[row + c];
    }
  }
}

// ---- tiny pixel font (4x5 glyphs, 5 px advance, no antialiasing) ------------
const FONT_SRC = {
  A: '01101001111110011001', B: '11101001111010011110', C: '01111000100010000111', D: '11101001100110011110',
  E: '11111000111010001111', F: '11111000111010001000', G: '01111000101110010111', H: '10011001111110011001',
  I: '01100100010001000110', J: '00110001000110010110', K: '10011010110010101001', L: '10001000100010001111',
  M: '10011111111110011001', N: '10011101101110011001', O: '01101001100110010110', P: '11101001111010001000',
  Q: '01101001100110100101', R: '11101001111010101001', S: '01111000011000011110', T: '11110100010001000100',
  U: '10011001100110010110', V: '10011001100101100110', W: '10011001111111111001', X: '10010110011001101001',
  Y: '10011001011001000100', Z: '11110010010010001111',
  0: '01101001101111010110', 1: '01001100010001001110', 2: '11100001011010001111', 3: '11100001011000011110',
  4: '10011001111100010001', 5: '11111000111000011110', 6: '01111000111010010110', 7: '11110001001001000100',
  8: '01101001011010010110', 9: '01101001011100011110',
  ' ': '00000000000000000000', '.': '00000000000000000100', ',': '00000000000001001000', '!': '01000100010000000100',
  '?': '11100001011000000100', '-': '00000000111000000000', '+': '00000100111001000000', '/': '00010010010010001000',
  ':': '00000100000001000000', '(': '00100100010001000010', ')': '01000010001000100100', "'": '01000100000000000000',
  '=': '00001110000011100000', '%': '10010010010010001001', '>': '10000100001000101000', '<': '00010010010010000001',
  '*': '00001010010010100000', '^': '01001010010100000000', '_': '00000000000000001111', '[': '01100100010001000110',
  ']': '01100010001000100110', '~': '00000000110110000000',
};
const FONT = {};
for (const k in FONT_SRC) {
  const g = new Uint8Array(20);
  for (let i = 0; i < 20; i++) g[i] = FONT_SRC[k].charCodeAt(i) === 49 ? 1 : 0;
  FONT[k] = g;
}
function textW(s) { return s.length * 5 - 1; }
function text(s, x, y, c, sh) {
  s = String(s).toUpperCase();
  x = Math.round(x); y = Math.round(y);
  for (let pass = sh === undefined ? 1 : 0; pass < 2; pass++) {
    const col = pass === 0 ? sh : c, ox = pass === 0 ? 1 : 0, oy = pass === 0 ? 1 : 0;
    let cx = x + ox;
    for (let i = 0; i < s.length; i++, cx += 5) {
      const g = FONT[s[i]] || FONT['?'];
      for (let r = 0; r < 5; r++) for (let q = 0; q < 4; q++) if (g[r * 4 + q]) px(cx + q, y + oy + r, col);
    }
    if (sh === undefined) break;
  }
}
function textC(s, cx, y, c, sh) { text(s, Math.round(cx - textW(s) / 2), y, c, sh); }
