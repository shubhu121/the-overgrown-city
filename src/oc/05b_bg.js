// ============================================================================
// BACKGROUND — dithered sky, sun / moon / stars / clouds, and four parallax
// layers per biome (far ridges 80% hazed, mid hills 30%, near layer 4%, and
// foreground silhouettes that pass in front of the action). Every layer blends
// toward the sky colour of the same screen row, with extra haze at the base of
// each range. Foliage moves as a travelling wave (see swayOffset).
// ============================================================================
const SW = 960, SH = 270;
function mkStrip() { return { w: SW, h: SH, d: new Uint8Array(SW * SH).fill(255), clumps: [] }; }
function sp(st, x, y, c) { x = ((x % SW) + SW) % SW; if (y >= 0 && y < SH) st.d[y * SW + x] = c; }
function sgetS(st, x, y) { x = ((x % SW) + SW) % SW; return (y < 0 || y >= SH) ? 255 : st.d[y * SW + x]; }   // (named apart from the sprite accessor sget)
function srect(st, x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) sp(st, x + i, y + j, c); }
function sdisc(st, cx, cy, r, c) { for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y + 0.25)); for (let x = -w; x <= w; x++) sp(st, cx + x, cy + y, c); } }
function pnoise(x, seed, scale) { const a = x / SW * Math.PI * 2; return vnoise(Math.cos(a) * scale + 50, Math.sin(a) * scale + 50, seed); }   // seamless across the strip
function pfbm(x, seed, scale, oct) { let s = 0, amp = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += pnoise(x, seed + i * 13, scale * (1 << i)) * amp; n += amp; amp *= 0.5; } return s / n; }

function gRidge(st, base, amp, scale, seed, cols, jag, ceil) {
  const hfun = x => {
    const n = Math.pow(pfbm(x, seed, scale, 3), 1.3);
    const j = jag ? (hash2(x >> 1, seed, 3) - 0.5) * jag : 0;
    return Math.round(ceil ? base + amp * n + j : base - amp * n + j);
  };
  for (let x = 0; x < SW; x++) {
    const y0 = hfun(x);
    for (let y = ceil ? 0 : y0; ceil ? y <= y0 : y < SH; y++) {
      const d = ceil ? y0 - y : y - y0;
      let c = cols[0];
      if (d === 0) c = cols[1];
      else if (d < 7 && BAYER4[(x & 3) | ((y & 3) << 2)] < (7 - d) * 2) c = cols[1];
      else if (hash2(x >> 1, y >> 1, seed + 5) < 0.06) c = cols[2];
      else if (hash2(x >> 2, y >> 1, seed + 6) < 0.05) c = cols[1];
      st.d[y * SW + x] = c;
    }
  }
  return hfun;
}
function gBumps(st, hfun, rmin, rmax, step, seed, cols, ceil) {
  for (let x = 0; x < SW; x += step) {
    const r = rmin + Math.floor(hash2(x, seed, 1) * (rmax - rmin + 1)), cy = ceil ? hfun(x) - Math.floor(r * 0.4) : hfun(x) - Math.floor(r * 0.3);
    for (let y = -r; y <= r; y++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + y * y > r * r) continue;
      const lit = ceil ? y > r * 0.2 : y < -r * 0.25;
      const h = hash2(x + dx, cy + y, seed + 2);
      sp(st, x + dx, cy + y, lit ? (h < 0.55 ? cols[1] : cols[0]) : (h < 0.12 ? cols[2] : cols[0]));
    }
  }
}
function gTower(st, x, baseY, w, h, cols, seed, win) {
  const top = baseY - h;
  for (let y = top; y < baseY; y++) for (let i = 0; i < w; i++) {
    let c = cols[0];
    if (i === 0) c = cols[1]; else if (i >= w - 2) c = cols[2];
    if ((y - top) % 7 === 6 && i > 0 && i < w - 2) c = cols[2];
    if (hash2(x + i, y, seed) < 0.07) c = cols[1];
    // broken corner
    if (i > w - 8 && y < top + (i - (w - 8)) * 2 + hash2(i, seed, 9) * 3) continue;
    sp(st, x + i, y, c);
  }
  for (let s = 1; s <= 2; s++) { const ww = w - s * 8; if (ww > 6) for (let y = top - s * 7; y < top - (s - 1) * 7; y++) for (let i = 0; i < ww; i++) sp(st, x + s * 4 + i, y, i === 0 ? cols[1] : i === ww - 1 ? cols[2] : cols[0]); }
  if (win) for (let wy = top + 10; wy < baseY - 12; wy += 16) for (let wx = 5; wx < w - 7; wx += 9) {
    if (hash2(wx, wy, seed + 4) < 0.3) continue;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) sp(st, x + wx + i, wy + j, C.WIN);
  }
}
function gTree(st, x, baseY, th, tw, cr, cols, seed, anim) {
  for (let y = baseY - th; y < baseY; y++) for (let i = 0; i < tw; i++) {
    const wob = Math.round(Math.sin(y * 0.09 + seed) * 1.2);
    let c = cols.t0; if (i === 0) c = cols.t1; else if (i === tw - 1) c = cols.t2;
    if (hash2(x + i, y >> 1, seed) < 0.18) c = cols.t2;
    sp(st, x - (tw >> 1) + i + wob, y, c);
  }
  const cy = baseY - th - Math.floor(cr * 0.35);
  const blobs = [];
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + seed, d = cr * (0.3 + 0.35 * hash2(i, seed, 5)); blobs.push([x + Math.cos(a) * d, cy + Math.sin(a) * d * 0.6, cr * (0.42 + 0.22 * hash2(i, seed, 6))]); }
  blobs.push([x, cy, cr * 0.7]);
  for (let y = cy - cr; y <= cy + cr; y++) for (let dx = -cr; dx <= cr; dx++) {
    let inside = false;
    for (const b of blobs) { const ex = x + dx - b[0], ey = y - b[1]; if (ex * ex + ey * ey <= b[2] * b[2]) { inside = true; break; } }
    if (!inside) continue;
    const h = hash2(x + dx, y, seed + 7), rel = (y - cy) / cr;
    let c = cols.c0;
    if (rel < -0.35) c = h < 0.5 ? cols.c1 : cols.c0; else if (rel > 0.45) c = h < 0.5 ? cols.c2 : cols.c0; else if (h < 0.12) c = cols.c1; else if (h > 0.9) c = cols.c2;
    sp(st, x + dx, y, c);
  }
  if (anim) for (let i = 0; i < 9; i++) {
    const a = hash2(i, seed, 11) * Math.PI * 2, d = cr * (0.2 + 0.6 * hash2(i, seed, 12));
    st.clumps.push({ x: ((Math.round(x + Math.cos(a) * d) % SW) + SW) % SW, y: Math.round(cy + Math.sin(a) * d * 0.6 - 2), v: (i + seed) % 6, r: i % 3 === 0 ? 1 : 0 });
  }
}
function gColumn(st, x, baseY, h, w, cols, broken, seed) {
  const top = baseY - h;
  for (let y = top; y < baseY - 3; y++) for (let i = 0; i < w; i++) {
    let c = (i % 3 === 1) ? cols[1] : cols[0];
    if (i === 0) c = cols[2]; else if (i >= w - 2) c = cols[3];
    if (broken && y < top + 5 + hash2(i, seed, 3) * 6) continue;
    if (hash2(x + i, y >> 2, seed) < 0.06) c = cols[3];
    sp(st, x + i, y, c);
  }
  for (let i = -2; i < w + 2; i++) { for (let j = 0; j < 3; j++) sp(st, x + i, baseY - 3 + j, i < 0 || j === 0 ? cols[2] : i >= w ? cols[3] : cols[1]); }
  if (!broken) for (let i = -2; i < w + 2; i++) { for (let j = 0; j < 4; j++) sp(st, x + i, top + j - 3 + (j === 3 ? 1 : 0), i < 0 ? cols[2] : i >= w ? cols[3] : j === 0 ? cols[2] : cols[1]); }
}
function gSpike(st, x, y0, len, w, dir, cols, edge) {
  for (let i = 0; i < len; i++) {
    const half = Math.round(w * (1 - i / len));
    for (let px = -half; px <= half; px++) {
      let c = px < -half * 0.3 ? cols[1] : px > half * 0.4 ? cols[2] : cols[0];
      if (edge && (px === -half || px === half)) c = edge;
      sp(st, x + px, dir > 0 ? y0 + i : y0 - i, c);
    }
  }
}
function gVine(st, x, y0, len, cols, seed) {
  for (let i = 0; i < len; i++) {
    const xx = x + Math.round(Math.sin(i * 0.16 + seed) * 2);
    sp(st, xx, y0 + i, cols[0]);
    if (i % 7 === 3) { sp(st, xx - 1, y0 + i, cols[1]); sp(st, xx - 2, y0 + i + 1, cols[1]); sp(st, xx + 1, y0 + i + 2, cols[1]); sp(st, xx + 2, y0 + i + 3, cols[1]); }
  }
}
function gFrond(st, x, y, len, dir, cols, seed) {       // big drooping frond silhouette
  for (let i = 0; i < len; i++) {
    const t = i / len, cx = x + dir * (t * len * 0.5 + Math.sin(t * 2.2 + seed) * 6), cy = y + t * len * 0.82 + Math.sin(t * 3) * 3;
    sp(st, Math.round(cx), Math.round(cy), cols[1]);
    const lw = Math.round(Math.sin(Math.min(1, t * 1.12) * Math.PI) * len * 0.2);
    for (let k = 1; k <= lw; k++) {
      const drop = k * 0.6;
      sp(st, Math.round(cx - k * 0.8), Math.round(cy + drop), cols[0]); sp(st, Math.round(cx + k * 0.8), Math.round(cy + drop), cols[0]);
      if (k % 4 === 0) sp(st, Math.round(cx - k * 0.8), Math.round(cy + drop + 1), cols[1]);
    }
  }
}
function gBroadleaf(st, x, y, len, w, dir, cols) {              // broad leaf rising from the ground
  for (let i = 0; i < len; i++) {
    const t = i / len, half = Math.round(w * Math.sin(Math.min(1, t * 1.05 + 0.08) * Math.PI)), cx = x + dir * t * len * 0.45;
    for (let k = -half; k <= half; k++) sp(st, Math.round(cx + k), y - i, k === -half || (Math.abs(k) < 1 && (i & 1)) ? cols[1] : cols[0]);
  }
}
function gWall(st, y0, y1, cols, seed) {
  for (let y = y0; y < y1; y++) for (let x = 0; x < SW; x++) {
    const row = Math.floor((y - y0) / 9), off = (row % 2) * 9, bx = (x + off) % 18;
    let c = cols[0];
    if (y === y0) c = cols[1];
    else if ((y - y0) % 9 === 8 || bx === 17) c = cols[2];
    else if (hash2(x >> 1, y >> 1, seed) < 0.07) c = cols[1];
    st.d[y * SW + x] = c;
  }
}
function gArch(st, x, baseY, w, h, cols) {
  const r = w >> 1, cy = baseY - h + r;
  for (let y = -r; y <= 0; y++) for (let dx = -r; dx <= r; dx++) {
    const d = Math.sqrt(dx * dx + y * y);
    if (d <= r && d >= r - 4) sp(st, x + r + dx, cy + y, d > r - 1.2 ? cols[1] : cols[0]);
  }
  for (let y = cy; y < baseY; y++) for (let i = 0; i < 4; i++) { sp(st, x + i, y, i === 0 ? cols[1] : cols[0]); sp(st, x + w - 4 + i, y, i === 3 ? cols[2] : cols[0]); }
}
function gStatue(st, x, baseY, h, cols) {
  for (let y = 0; y < h; y++) for (let i = -6; i <= 6; i++) {
    const hh = h - y, w = hh > h - 5 ? 4 : hh > h - 9 ? 6 : hh > 4 ? 5 : 7;
    if (Math.abs(i) > w) continue;
    sp(st, x + i, baseY - h + y, i < -w + 2 ? cols[1] : i > w - 2 ? cols[2] : cols[0]);
  }
}

const BIOMES = {
  canopy: { sky: [C.STEEL, C.SKY, C.PALE, C.MIST], sun: 1, stars: 1, clouds: 1 },
  court: { sky: [C.STEEL, C.SKY, C.PALE, C.MIST], sun: 1, stars: 1, clouds: 1 },
  ruin: { sky: [C.STEEL, C.SKY, C.PALE, C.MIST], sun: 1, stars: 1, clouds: 1 },
  tunnel: { sky: [C.INK, C.INK2, C.NAVY, C.STONE0] },
  flooded: { sky: [C.INK2, C.NAVY, C.STEEL, C.TEAL0] },
  crystal: { sky: [C.INK, C.INK2, C.CRYS0, C.NAVY] },
  temple: { sky: [C.INK, C.INK2, C.JUNG1, C.NAVY] },
  vault: { sky: [C.INK, C.INK2, C.STONE0, C.STONE1] },
};
const LAYERS = [
  { key: 'far', haze: 0.80, speed: 0.10, baseY: 200 },
  { key: 'mid', haze: 0.30, speed: 0.26, baseY: 215 },
  { key: 'near', haze: 0.04, speed: 0.55, baseY: 240 },
  { key: 'fore', haze: 0, speed: 1.35, baseY: 270 },
];

function genBiome(biome) {
  const out = {};
  const mk = () => mkStrip();
  if (biome === 'canopy' || biome === 'court') {
    const towers = biome === 'court';
    out.far = mk(); { const h = gRidge(out.far, 198, 112, 5, 11, [C.NAVY, C.STEEL, C.INK2], 3); gBumps(out.far, h, 3, 6, 8, 12, [C.NAVY, C.STEEL]); }
    out.mid = mk(); {
      const h = gRidge(out.mid, 216, 84, 7, 21, [C.JUNG1, C.JUNG2, C.JUNG0], 0);
      gBumps(out.mid, h, 5, 11, 12, 22, [C.JUNG1, C.JUNG2, C.JUNG0]);
      gTower(out.mid, 150, 220, 28, towers ? 110 : 74, [C.STONE1, C.STONE2, C.STONE0], 31, 1);
      gTower(out.mid, 430, 216, 38, towers ? 150 : 104, [C.STONE1, C.STONE2, C.STONE0], 32, 1);
      gTower(out.mid, 610, 222, 24, 58, [C.STONE1, C.STONE2, C.STONE0], 33, 1);
      gTower(out.mid, 810, 218, 32, towers ? 128 : 86, [C.STONE1, C.STONE2, C.STONE0], 34, 1);
    }
    out.near = mk();
    for (const [x, th, cr, sd] of [[80, 150, 34, 1], [285, 118, 28, 2], [455, 172, 38, 3], [675, 128, 30, 4], [865, 160, 36, 5]])
      gTree(out.near, x, 272, th, 9, cr, { t0: C.BARK0, t1: C.BARK1, t2: C.INK, c0: C.JUNG1, c1: C.JUNG2, c2: C.JUNG0 }, sd, true);
    for (const [x, y, len] of [[160, 0, 120], [380, 0, 96], [590, 0, 132], [770, 0, 104]]) gVine(out.near, x, y, len, [C.JUNG1, C.JUNG2], x);
    out.fore = mk();
    for (let y = 0; y < 270; y++) {                              // one dark trunk that drifts past
      const w = 7 + Math.round(Math.sin(y * 0.05) * 2);
      for (let i = -w; i <= w; i++) sp(out.fore, 300 + i, y, i < -w + 2 ? C.JUNG0 : C.INK);
    }
    for (const [x, len, dir] of [[60, 84, 1], [210, 60, -1], [470, 92, 1], [640, 70, -1], [820, 88, 1], [930, 56, -1]]) gFrond(out.fore, x, -4, len, dir, [C.INK, C.JUNG0], x);
  } else if (biome === 'ruin') {
    out.far = mk(); { const h = gRidge(out.far, 196, 96, 5, 41, [C.NAVY, C.STEEL, C.INK2], 2); gTower(out.far, 300, 190, 30, 90, [C.NAVY, C.STEEL, C.INK2], 42, 0); gTower(out.far, 700, 186, 36, 110, [C.NAVY, C.STEEL, C.INK2], 43, 0); }
    out.mid = mk(); {
      gWall(out.mid, 120, 270, [C.STONE1, C.STONE2, C.STONE0], 51);
      for (let x = 20; x < SW; x += 120) { gTower(out.mid, x, 122, 40, 60, [C.STONE1, C.STONE2, C.STONE0], 52 + x, 1); for (let i = 0; i < 40; i++) if (hash2(x + i, 0, 55) < 0.5 + (i - 20) * 0.02) for (let y = 120; y < 130 + hash2(x + i, 1, 55) * 14; y++) sp(out.mid, x + i, y, 255); }
    }
    out.near = mk();
    for (let x = 60; x < SW; x += 150) gColumn(out.near, x, 272, 250, 12, [C.STONE1, C.STONE2, C.STONE3, C.STONE0], (x / 150) % 3 === 1, x);
    for (let x = 135; x < SW; x += 300) gArch(out.near, x, 272, 60, 150, [C.STONE1, C.STONE2]);
    out.fore = mk();
    for (let x = 200; x < SW; x += 420) gColumn(out.fore, x, 274, 274, 18, [C.INK, C.JUNG0, C.INK2, C.INK], x % 840 === 200, x);
  } else if (biome === 'tunnel') {
    out.far = mk(); { const h = gRidge(out.far, 96, 70, 6, 61, [C.INK2, C.NAVY, C.INK], 4, true); gBumps(out.far, h, 4, 9, 10, 62, [C.INK2, C.NAVY, C.INK], true); const h2 = gRidge(out.far, 214, 50, 6, 63, [C.INK2, C.NAVY, C.INK], 4); gBumps(out.far, h2, 4, 8, 11, 64, [C.INK2, C.NAVY, C.INK]); }
    out.mid = mk(); {
      const h = gRidge(out.mid, 70, 60, 7, 71, [C.STONE0, C.STONE1, C.INK], 5, true);
      for (let x = 30; x < SW; x += 46) gSpike(out.mid, x, h(x), 24 + Math.floor(hash2(x, 0, 72) * 60), 5 + Math.floor(hash2(x, 1, 72) * 6), 1, [C.STONE0, C.STONE1, C.INK]);
      for (const x of [140, 400, 690, 900]) { for (let y = 40; y < 270; y++) { const w = 12 + Math.round(Math.sin(y * 0.05 + x) * 4); for (let i = -w; i <= w; i++) sp(out.mid, x + i, y, i < -w + 3 ? C.STONE1 : i > w - 4 ? C.INK : C.STONE0); } }
      const h2 = gRidge(out.mid, 226, 44, 7, 73, [C.STONE0, C.STONE1, C.INK], 3); gBumps(out.mid, h2, 5, 10, 14, 74, [C.STONE0, C.STONE1, C.INK]);
    }
    out.near = mk();
    for (let x = 20; x < SW; x += 70) gSpike(out.near, x, 0, 30 + Math.floor(hash2(x, 0, 81) * 70), 6 + Math.floor(hash2(x, 1, 81) * 7), 1, [C.BARK0, C.BARK1, C.INK]);
    for (const [x, len] of [[90, 150], [260, 110], [350, 170], [520, 130], [640, 160], [800, 120], [930, 150]]) gVine(out.near, x, 0, len, [C.BARK1, C.BARK2], x);
    { const h2 = gRidge(out.near, 240, 30, 8, 82, [C.BARK0, C.BARK1, C.INK], 3); gBumps(out.near, h2, 6, 12, 16, 83, [C.BARK0, C.BARK1, C.INK]); }
    out.fore = mk();
    for (const [x, len, w] of [[90, 96, 10], [250, 58, 8], [470, 118, 12], [640, 70, 9], [830, 102, 11]]) gSpike(out.fore, x, -2, len, w, 1, [C.INK, C.JUNG0, C.INK]);
    for (const [x, len] of [[340, 78], [720, 96]]) gVine(out.fore, x, 0, len, [C.INK, C.JUNG0], x);
  } else if (biome === 'flooded') {
    out.far = mk(); { gWall(out.far, 150, 270, [C.NAVY, C.STEEL, C.INK2], 91); for (let x = 40; x < SW; x += 160) gArch(out.far, x, 152, 80, 110, [C.NAVY, C.STEEL]); }
    out.mid = mk(); { gWall(out.mid, 104, 270, [C.STONE0, C.STONE1, C.INK], 101); for (let x = 0; x < SW; x += 96) { gColumn(out.mid, x + 30, 270, 166, 14, [C.STONE0, C.STONE1, C.STONE2, C.INK], false, x); for (let wy = 0; wy < 4; wy++) for (let i = 0; i < 10; i++) for (let j = 0; j < 16; j++) if (!(i === 5 || j === 8)) sp(out.mid, x + 70 + i, 128 + wy * 22 + j, C.WIN); } }
    out.near = mk(); for (let x = 70; x < SW; x += 240) gColumn(out.near, x, 272, 262, 16, [C.STONE1, C.STONE2, C.STONE3, C.STONE0], (x / 240) % 2 === 1, x);
    for (const [x, len] of [[180, 150], [420, 120], [610, 170], [850, 130]]) gVine(out.near, x, 0, len, [C.JUNG1, C.JUNG2], x);
    out.fore = mk(); for (let x = 330; x < SW; x += 480) gColumn(out.fore, x, 274, 274, 20, [C.INK, C.JUNG0, C.INK2, C.INK], false, x);
  } else if (biome === 'crystal') {
    out.far = mk(); { const h = gRidge(out.far, 206, 80, 6, 111, [C.INK2, C.CRYS0, C.INK], 4); for (let x = 20; x < SW; x += 58) gSpike(out.far, x, h(x) + 4, 30 + Math.floor(hash2(x, 0, 112) * 70), 6 + Math.floor(hash2(x, 1, 112) * 8), -1, [C.CRYS0, C.CRYS1, C.INK2], C.CRYS1); }
    out.mid = mk(); {
      const h = gRidge(out.mid, 222, 60, 7, 121, [C.STONE0, C.STONE1, C.INK], 4);
      for (let x = 50; x < SW; x += 120) { gSpike(out.mid, x, h(x) + 6, 60 + Math.floor(hash2(x, 0, 122) * 70), 10 + Math.floor(hash2(x, 1, 122) * 8), -1, [C.CRYS0, C.CRYS1, C.INK2], C.CRYS2); gSpike(out.mid, x + 26, h(x + 26) + 6, 30 + Math.floor(hash2(x, 2, 122) * 40), 7, -1, [C.CRYS0, C.CRYS1, C.INK2], C.CRYS1); }
      for (let x = 30; x < SW; x += 90) gSpike(out.mid, x, 0, 24 + Math.floor(hash2(x, 3, 123) * 50), 6 + Math.floor(hash2(x, 4, 123) * 6), 1, [C.CRYS0, C.CRYS1, C.INK2], C.CRYS1);
    }
    out.near = mk(); { const h = gRidge(out.near, 244, 34, 8, 131, [C.INK2, C.NAVY, C.INK], 3); for (let x = 10; x < SW; x += 64) gSpike(out.near, x, h(x) + 6, 34 + Math.floor(hash2(x, 0, 132) * 60), 8 + Math.floor(hash2(x, 1, 132) * 8), -1, [C.CRYS0, C.CRYS1, C.INK2], C.CRYS2); for (let x = 40; x < SW; x += 110) gSpike(out.near, x, 0, 30 + Math.floor(hash2(x, 2, 133) * 50), 7, 1, [C.CRYS0, C.CRYS1, C.INK2], C.CRYS1); }
    out.fore = mk(); for (let x = 150; x < SW; x += 380) { gSpike(out.fore, x, 272, 64, 13, -1, [C.INK, C.JUNG0, C.INK], C.INK); gSpike(out.fore, x + 20, 272, 38, 9, -1, [C.INK, C.JUNG0, C.INK], C.INK); }
  } else if (biome === 'temple') {
    out.far = mk(); { gWall(out.far, 170, 270, [C.JUNG1, C.NAVY, C.INK2], 141); for (const [x, w, h] of [[120, 120, 110], [420, 180, 150], [760, 130, 120]]) for (let s = 0; s < 4; s++) for (let y = 170 - h + s * 16; y < 170 - h + (s + 1) * 16; y++) for (let i = s * 14; i < w - s * 14; i++) sp(out.far, x + i, y, i === s * 14 ? C.NAVY : C.JUNG1); }
    out.mid = mk(); { gWall(out.mid, 96, 270, [C.STONE0, C.STONE1, C.INK], 151); for (let x = 0; x < SW; x += 120) { gColumn(out.mid, x + 20, 270, 174, 18, [C.STONE0, C.STONE1, C.STONE2, C.INK], false, x); if ((x / 120) % 2 === 0) gStatue(out.mid, x + 78, 270, 70, [C.STONE0, C.STONE1, C.INK]); } }
    out.near = mk(); for (let x = 90; x < SW; x += 320) gColumn(out.near, x, 272, 264, 20, [C.STONE1, C.STONE2, C.STONE3, C.STONE0], false, x);
    out.fore = mk(); for (let x = 260; x < SW; x += 520) gColumn(out.fore, x, 274, 274, 24, [C.INK, C.JUNG0, C.INK2, C.INK], false, x);
  } else {  // vault
    out.far = mk(); { gWall(out.far, 130, 270, [C.STONE0, C.STONE1, C.INK], 161); for (let x = 30; x < SW; x += 120) for (let y = 150; y < 230; y++) for (let i = 0; i < 40; i++) if (Math.hypot(i - 20, (y - 190) * 1.2) < 18) sp(out.far, x + i, y, C.INK); }
    out.mid = mk(); { gWall(out.mid, 90, 270, [C.STONE0, C.STONE1, C.INK], 171); for (let x = 0; x < SW; x += 160) gColumn(out.mid, x + 40, 270, 180, 16, [C.STONE0, C.STONE1, C.STONE2, C.INK], false, x); }
    out.near = mk(); for (let x = 140; x < SW; x += 360) gColumn(out.near, x, 272, 262, 18, [C.STONE1, C.STONE2, C.STONE3, C.STONE0], (x / 360) % 2 === 0, x);
    out.fore = mk(); for (let x = 420; x < SW; x += 600) gColumn(out.fore, x, 274, 274, 22, [C.INK, C.JUNG0, C.INK2, C.INK], false, x);
  }
  return out;
}

// ---- travelling-wave foliage ----------------------------------------------------
// gust strength 0..1 moving downwind (to the right); calm air between gusts
function gustAt(x, t) {
  const ph = t * 0.42 - x * 0.0032;
  const s = Math.sin(ph) * 0.5 + 0.5, g = Math.sin(ph * 2.7 + 1.3) * 0.5 + 0.5;
  return Math.max(0, s * s * 0.75 + g * 0.25 - 0.22) / 0.78;
}
const SWAY_LOOP = [0, 1, 1, 0, 0, -1, -1, 0];        // one-pixel loop, eight poses
function swayOffset(x, t, ph) {
  const G = gustAt(x, t);
  const A = G < 0.06 ? 0 : G < 0.42 ? 1 : G < 0.72 ? 2 : 3;   // gusts widen the loop to 2-3 px
  if (A === 0) return 0;                                       // still air
  const pose = Math.floor(t * 10);                             // about ten poses per second
  const k = (((pose - Math.floor(x * 0.06) + (ph | 0)) % 8) + 8) % 8;   // each clump delayed by its distance downwind
  return SWAY_LOOP[k] * A;
}

// ---- per-frame sky + layers ------------------------------------------------------
const skyA = new Uint8Array(H), skyB = new Uint8Array(H), skyT = new Uint8Array(H), skyRow = new Uint32Array(H);
const hazeTabs = [new Uint32Array(H * NC), new Uint32Array(H * NC), new Uint32Array(H * NC)];
const stripCache = {};
const STARS = [];
for (let i = 0; i < 70; i++) STARS.push([Math.floor(hash2(i, 1, 201) * W), Math.floor(hash2(i, 2, 201) * 150), hash2(i, 3, 201)]);
const CLOUDS = [];
for (let i = 0; i < 5; i++) CLOUDS.push({ x: Math.floor(hash2(i, 1, 301) * SW), y: 20 + Math.floor(hash2(i, 2, 301) * 90), w: 40 + Math.floor(hash2(i, 3, 301) * 50), sp: 0.02 + hash2(i, 4, 301) * 0.03 });

function setSky(biome) {
  const g = BIOMES[biome].sky, stops = [0, 0.34, 0.68, 1];
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    let i = 0; while (i < 2 && t > stops[i + 1]) i++;
    const f = Math.min(1, Math.max(0, (t - stops[i]) / (stops[i + 1] - stops[i])));
    skyA[y] = g[i]; skyB[y] = g[i + 1]; skyT[y] = Math.round(f * 16);
    const a = unpack3(lutDark[g[i]]), b = unpack3(lutDark[g[i + 1]]);
    skyRow[y] = pack3(mix3(a, b, f));
  }
}
function drawSky(biome, tod, t, ox) {
  for (let y = 0; y < H; y++) {
    const a = lutDark[skyA[y]], b = lutDark[skyB[y]], th = skyT[y], row = y * W, by = (y & 3) << 2;
    for (let x = 0; x < W; x++) fb[row + x] = BAYER4[(x & 3) | by] < th ? b : a;
  }
  const B = BIOMES[biome];
  if (B.stars) {
    const night = tod.night;                       // 0..1
    const n = Math.floor(STARS.length * night);
    for (let i = 0; i < n; i++) {
      const s = STARS[i];
      if (((Math.floor(t * 6) + i * 7) % 23) === 0) continue;       // twinkle
      px((s[0] + Math.floor(ox * 0.02)) % W, s[1], s[2] < 0.3 ? C.WHITE : C.MIST);
    }
  }
  if (B.sun) {
    // one disc serves as sun and moon; the LUT recolours it, its place follows the hour
    const p = tod.phase, b = tod.blend, pos = [[352, 46], [128, 150], [336, 58], [112, 142]];
    const a = pos[p], c = pos[(p + 1) & 3];
    const sx = Math.round(a[0] + (c[0] - a[0]) * b), sy = Math.round(a[1] + (c[1] - a[1]) * b);
    for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) {
      const d = Math.sqrt(x * x + y * y);
      if (d <= 10.5) { if (tod.night > 0.5 && Math.hypot(x - 5, y + 3) < 8.5) continue; px(sx + x, sy + y, C.WHITE); }
      else if (d <= 15 && BAYER4[((sx + x) & 3) | (((sy + y) & 3) << 2)] < 6) px(sx + x, sy + y, C.MIST);
      else if (d <= 20 && BAYER4[((sx + x) & 3) | (((sy + y) & 3) << 2)] < 2) px(sx + x, sy + y, C.PALE);
    }
  }
  if (B.clouds) {
    for (const c of CLOUDS) {
      const cx = ((Math.floor(c.x + t * c.sp + ox * 0.05) % SW) + SW) % SW - 60;
      for (let i = 0; i < 5; i++) {
        const bx = cx + i * (c.w / 5), by = c.y + (i % 2 === 0 ? 0 : 3), br = 6 + (i === 2 ? 5 : i === 1 || i === 3 ? 3 : 0);
        for (let y = -br; y <= 3; y++) for (let x = -br * 2; x <= br * 2; x++) {
          if ((x * x) / 4 + y * y > br * br) continue;
          const lv = y < -br * 0.4 ? 11 : y < 0 ? 8 : 5;
          if (BAYER4[((bx + x) & 3) | (((by + y) & 3) << 2)] < lv) px(bx + x, by + y, y < -br * 0.4 ? C.WHITE : C.MIST);
        }
      }
    }
  }
}
function buildHaze(li, layer) {
  const tab = hazeTabs[li];
  for (let y = 0; y < H; y++) {
    const extra = Math.min(1, Math.max(0, (y - (layer.baseY - 46)) / 46)) * 0.12;   // a little extra haze at the base of the range
    const amt = Math.min(0.94, layer.haze + extra), row = y * NC, sk = skyRow[y];
    if (amt <= 0) { for (let c = 0; c < NC; c++) tab[row + c] = lutDark[c]; continue; }
    const sr = sk & 255, sg = (sk >>> 8) & 255, sb = (sk >>> 16) & 255;
    for (let c = 0; c < NC; c++) {
      const v = lutDark[c], r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255;
      tab[row + c] = (0xff000000 | (Math.round(b + (sb - b) * amt) << 16) | (Math.round(g + (sg - g) * amt) << 8) | Math.round(r + (sr - r) * amt)) >>> 0;
    }
  }
}
function drawParallax(room, cam, t, pass) {
  const biome = room.biome;
  let set = stripCache[biome];
  if (!set) set = stripCache[biome] = genBiome(biome);
  const roomMidY = (room.y0 + room.y1) / 2;
  for (let li = 0; li < 4; li++) {
    if ((pass === 0 && li === 3) || (pass === 1 && li < 3)) continue;
    const L = LAYERS[li], st = set[L.key];
    if (pass === 0) buildHaze(li, L);
    const off = Math.floor(cam.x * L.speed) + room.gx * 131 + room.gy * 57 + li * 211;
    const oy = Math.round((cam.y - roomMidY) * L.speed * 0.55) + (li === 3 ? 6 : 0);
    for (let sx = -(((off % SW) + SW) % SW); sx < W; sx += SW) {
      if (L.haze > 0) sprHaze(st, sx, oy, hazeTabs[li]); else spr(st, sx, oy);
      if (st.clumps.length) for (const c of st.clumps) {
        const dx = swayOffset(c.x + off, t, c.v * 3);
        const spr = art.leaf[c.v * 3 + c.r];
        if (L.haze > 0) sprHaze(spr, sx + c.x - (spr.w >> 1) + dx, oy + c.y - (spr.h >> 1) - (Math.abs(dx) > 1 ? 1 : 0), hazeTabs[li]);
        else spr(spr, sx + c.x - (spr.w >> 1) + dx, oy + c.y - (spr.h >> 1));
      }
    }
  }
}
