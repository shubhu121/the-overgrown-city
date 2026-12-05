// ============================================================================
// ART — every sprite is drawn procedurally from code at load (no image files).
// Tiles are 15x15 with four variants and edge-aware shading; all colours come
// from the 40-colour palette, so the time-of-day LUT applies to everything.
// ============================================================================
const art = { tiles: new Map(), walls: new Map(), spr: {}, leaf: [] };

const MATS = {
  [T.STONE]: { ramp: [C.STONE0, C.STONE1, C.STONE2, C.STONE3, C.STONE4, C.STONE5, C.STONE6], moss: [C.JUNG1, C.JUNG2, C.JUNG3, C.JUNG4, C.JUNG5], style: 'masonry' },
  [T.VAULT]: { ramp: [C.INK, C.STONE0, C.STONE1, C.STONE2, C.STONE3, C.STONE4, C.STONE5], moss: [C.JUNG0, C.JUNG1, C.JUNG2, C.JUNG3, C.JUNG4], style: 'masonry' },
  [T.TEMPLE]: { ramp: [C.INK, C.STONE0, C.STONE1, C.STONE2, C.STONE3, C.STONE4, C.STONE5], moss: [C.JUNG1, C.JUNG2, C.TEAL0, C.JUNG3, C.JUNG4], style: 'temple' },
  [T.EARTH]: { ramp: [C.INK, C.BARK0, C.BARK1, C.KHAKI, C.BARK2, C.BARK3, C.BARK4], style: 'earth' },
  [T.CRYS]: { ramp: [C.INK, C.INK2, C.NAVY, C.STONE1, C.STONE2, C.STONE3, C.CRYS1], style: 'rock' },
  [T.ROCK]: { ramp: [C.INK, C.INK2, C.STONE0, C.STONE1, C.STONE2, C.STONE3, C.STONE4], style: 'rock' },
};

// letter -> palette index, shared by every hand-drawn sprite table
const LEG = {
  k: C.INK, q: C.INK2, n: C.NAVY, s: C.STEEL, S: C.SKY, p: C.PALE, m: C.MIST, w: C.WHITE,
  g: C.JUNG0, G: C.JUNG1, h: C.JUNG2, H: C.JUNG3, j: C.JUNG4, J: C.JUNG5, l: C.JUNG6,
  a: C.STONE0, b: C.STONE1, c: C.STONE2, d: C.STONE3, e: C.STONE4, f: C.STONE5, F: C.STONE6,
  r: C.BARK0, R: C.BARK1, o: C.BARK2, O: C.BARK3, y: C.BARK4,
  x: C.RED, z: C.ORANGE, Y: C.YELLOW, v: C.CRYS0, V: C.CRYS1, W: C.CRYS2,
  t: C.TEAL0, T: C.TEAL1, P: C.PINK, i: C.PINKL, u: C.KHAKI, Z: C.WIN, '!': C.FLASH, '%': C.HALO,
};
function rowsSpr(rows) { return spriteFromRows(rows, LEG); }

function reliefPattern(s, kind, r) {
  const carve = (x, y) => {
    if (x < 0 || y < 0 || x >= TS || y >= TS) return;
    sset(s, x, y, r[1]);
    if (y + 1 < TS && sget(s, x, y + 1) !== r[1]) sset(s, x, y + 1, r[5]);
  };
  if (kind === 1) {              // wave band with dots
    for (let x = 0; x < TS; x++) {
      const wy = 7 + Math.round(Math.sin(x / TS * Math.PI * 2) * 2.6);
      carve(x, wy); carve(x, wy + 1);
      if (x % 5 === 2) carve(x, 3);
    }
  } else if (kind === 2) {       // concentric squares
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const d = Math.min(x, 14 - x, y, 14 - y); if (d % 3 === 1) carve(x, y); }
  } else if (kind === 3) {       // chevrons between two rails
    for (let y = 2; y <= 12; y++) for (let x = 0; x < TS; x++) if ((x + y) % 6 === 0 || (x - y + 60) % 6 === 0) carve(x, y);
    for (let x = 0; x < TS; x++) { carve(x, 1); carve(x, 13); }
  }
}

function genTile(type, variant, mask, relief, flags) {
  const M = MATS[type] || MATS[T.ROCK], r = M.ramp, s = mkSprite(TS, TS);
  const seed = type * 131 + variant * 17 + relief * 5, hs = (x, y) => hash2(x, y, seed);
  const top = mask & 1, right = mask & 2, down = mask & 4, left = mask & 8;
  if (M.style === 'masonry' || M.style === 'temple') {
    const j0 = [3, 7, 11][variant % 3], j1 = [0, 5, 9, 13][(variant + 1) % 4];
    const dk = M.style === 'temple' ? 1 : 0;       // temple stone sits one step darker
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const c0 = y < 7, ly = c0 ? y : y - 8, ch = c0 ? 7 : 8, jx = c0 ? j0 : j1;
      let col;
      if (y === 7 || x === jx) col = r[1 - dk < 0 ? 0 : 1 - dk];
      else {
        col = r[3 - dk];
        const bx = (x - jx - 1 + 15) % 15;
        if (ly === 0) col = r[5 - dk];
        if (bx === 0) col = r[4 - dk];
        if (ly === ch - 1) col = r[2 - dk < 0 ? 0 : 2 - dk];
        if (bx === 13) col = r[2 - dk < 0 ? 0 : 2 - dk];
        if (ly === 0 && bx === 0) col = r[6 - dk];
        if (ly === ch - 1 && bx === 13) col = r[1 - dk < 0 ? 0 : 1 - dk];
      }
      sset(s, x, y, col);
    }
    for (let k = 0; k < 5; k++) {                   // texture clusters
      const cx = 1 + Math.floor(hs(k, 1) * 13), cy = 1 + Math.floor(hs(k, 2) * 13);
      if (cy === 7 || cx === j0 || cx === j1 || (cy < 7) !== (cy < 8)) continue;
      const c = hs(k, 3) < 0.5 ? r[4 - dk] : r[2 - dk < 0 ? 0 : 2 - dk], n = 1 + Math.floor(hs(k, 4) * 3);
      for (let i = 0; i < n; i++) sset(s, cx + i, cy + (i === 2 ? 1 : 0), c);
    }
    if (variant === 3) {                            // a crack
      let cx = 4 + Math.floor(hs(9, 9) * 6);
      for (let y = 8; y < 14; y++) { sset(s, cx, y, r[1 - dk < 0 ? 0 : 1 - dk]); if (hs(cx, y) < 0.5) cx += hs(y, 7) < 0.5 ? 1 : -1; sset(s, cx + 1, y, r[5 - dk]); }
    }
    if (M.style === 'temple' && variant % 2 === 0) { // carved frieze
      for (let x = 0; x < TS; x++) { const k = x % 5; sset(s, x, 3, k === 0 || k === 4 ? r[0] : r[3]); sset(s, x, 4, k === 1 || k === 3 ? r[0] : r[3]); sset(s, x, 5, r[3]); }
    }
    if (relief) reliefPattern(s, relief, [r[0], r[1 - dk < 0 ? 0 : 1 - dk], r[2 - dk < 0 ? 0 : 2 - dk], r[3 - dk], r[4 - dk], r[5 - dk], r[6 - dk]]);
  } else if (M.style === 'earth') {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const n = vnoise(x * 0.42 + variant * 7.3, y * 0.42 + variant * 3.1, seed);
      sset(s, x, y, n > 0.72 ? r[3] : n < 0.28 ? r[1] : r[2]);
    }
    for (let k = 0; k < 2; k++) {                   // pebbles
      const px = 1 + Math.floor(hs(k, 11) * 11), py = 1 + Math.floor(hs(k, 12) * 11);
      sset(s, px, py, r[5]); sset(s, px + 1, py, r[4]); sset(s, px, py + 1, r[4]); sset(s, px + 1, py + 1, r[1]); sset(s, px + 2, py + 1, r[1]);
    }
    if (variant === 1) for (let y = 0; y < TS; y++) { const x = 5 + Math.round(Math.sin(y * 0.55 + variant) * 2); sset(s, x, y, r[4]); sset(s, x + 1, y, r[3]); }
    if (variant === 2) for (let x = 0; x < TS; x++) { const y = 9 + Math.round(Math.sin(x * 0.5) * 1.5); sset(s, x, y, r[4]); sset(s, x, y + 1, r[1]); }
  } else {                                         // faceted cavern rock
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const n = vnoise(x * 0.3 + variant * 5.7, y * 0.3 + variant * 2.3, seed);
      let col = r[2];
      if (n > 0.6) col = r[3]; else if (n < 0.36) col = r[1];
      if (Math.abs(n - 0.6) < 0.022) col = r[4];
      if (Math.abs(n - 0.36) < 0.018) col = r[0];
      sset(s, x, y, col);
    }
    for (let k = 0; k < 3; k++) if (hs(k, 31) < 0.6) { const px = 2 + Math.floor(hs(k, 32) * 11), py = 2 + Math.floor(hs(k, 33) * 11); sset(s, px, py, r[5]); sset(s, px + 1, py + 1, r[0]); }
  }
  // ---- exposed edges ----
  if (top) {
    if ((flags & 2) && M.moss) {                   // damp ground beside water
      for (let x = 0; x < TS; x++) {
        sset(s, x, 0, r[2]); sset(s, x, 1, hs(x, 40) < 0.5 ? r[2] : r[3]); sset(s, x, 2, hs(x, 41) < 0.3 ? C.TEAL0 : r[3]);
      }
    } else if ((flags & 1) && M.moss) {            // moss cap with drips
      const m = M.moss;
      for (let x = 0; x < TS; x++) {
        const h1 = hs(x, 20), h2 = hs(x, 21);
        sset(s, x, 0, h1 < 0.3 ? m[4] : m[3]);
        sset(s, x, 1, h2 < 0.25 ? r[5] : m[2]);
        if (h1 < 0.45) sset(s, x, 2, m[1]);
        if (h1 < 0.18) sset(s, x, 3, m[1]);
        if (h1 < 0.07) sset(s, x, 4, m[0]);
      }
    } else {
      for (let x = 0; x < TS; x++) { sset(s, x, 0, r[6]); if (sget(s, x, 1) !== r[1]) sset(s, x, 1, r[5]); }
    }
  }
  if (down) for (let x = 0; x < TS; x++) { sset(s, x, 14, C.INK); sset(s, x, 13, r[1]); }
  if (left) for (let y = 0; y < TS; y++) { sset(s, 0, y, r[1]); if (sget(s, 1, y) !== r[1]) sset(s, 1, y, r[4]); }
  if (right) for (let y = 0; y < TS; y++) { sset(s, 14, y, C.INK); sset(s, 13, y, r[2]); }
  if (top && left) sset(s, 0, 0, C.INK); if (top && right) sset(s, 14, 0, C.INK);
  if (down && left) sset(s, 0, 14, C.INK); if (down && right) sset(s, 14, 14, C.INK);
  return s;
}

function genPlat(variant, mossy, mat) {
  const s = mkSprite(TS, TS), r = (MATS[mat] || MATS[T.STONE]).ramp;
  for (let x = 0; x < TS; x++) {
    sset(s, x, 0, mossy && hash2(x, variant, 77) < 0.6 ? C.JUNG4 : r[6]);
    sset(s, x, 1, mossy && hash2(x, variant, 78) < 0.5 ? C.JUNG3 : r[5]);
    sset(s, x, 2, r[4]); sset(s, x, 3, r[3]); sset(s, x, 4, r[1]);
    if (hash2(x, variant, 79) < 0.22) sset(s, x, 5, C.JUNG2);
  }
  const jx = [4, 9, 12][variant % 3];
  for (let y = 1; y < 5; y++) sset(s, jx, y, r[1]);
  for (let y = 0; y < 5; y++) { sset(s, 0, y, y < 2 ? r[4] : r[2]); sset(s, 14, y, y < 2 ? r[2] : r[1]); }
  return s;
}
function genStair(dir, variant, mossy, mat) {
  const s = mkSprite(TS, TS), r = (MATS[mat] || MATS[T.STONE]).ramp;
  for (let lx = 0; lx < TS; lx++) {
    const k = dir > 0 ? Math.floor(lx / 5) : 2 - Math.floor(lx / 5), top = TS - (k + 1) * 5;
    for (let ly = top; ly < TS; ly++) {
      let col = r[3];
      if (ly === top) col = (mossy && hash2(lx, variant, 91) < 0.55) ? C.JUNG4 : r[6];
      else if (ly === top + 1) col = r[5];
      else if (ly === top + 2) col = r[4];
      if ((dir > 0 ? lx % 5 === 0 : lx % 5 === 4) && ly > top) col = ly === top + 4 ? r[1] : r[2];
      sset(s, lx, ly, col);
    }
  }
  return s;
}
function genBreak(variant, mat) {
  const s = genTile(mat, variant, 0, 0, 0), r = (MATS[mat] || MATS[T.STONE]).ramp;
  const cr = [[3, 1], [4, 2], [4, 3], [5, 4], [6, 5], [6, 6], [7, 7], [8, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13],
    [11, 2], [10, 3], [10, 4], [9, 5], [8, 6], [12, 8], [11, 9], [10, 10], [2, 8], [3, 9], [4, 10], [5, 11]];
  for (const [x, y] of cr) { sset(s, x + (variant % 2), y, C.INK); if (sget(s, x + (variant % 2) + 1, y) !== C.INK) sset(s, x + (variant % 2) + 1, y, r[6]); }
  return s;
}
function genCrumble(variant) {
  const s = mkSprite(TS, TS);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const n = vnoise(x * 0.5 + variant * 3, y * 0.5, 55);
    let col = n > 0.62 ? C.STONE4 : n < 0.34 ? C.STONE2 : C.STONE3;
    if (y === 0) col = C.STONE6; else if (y === 1) col = C.STONE5; else if (y === 14) col = C.INK;
    sset(s, x, y, col);
  }
  const cr = [[2, 2], [3, 3], [3, 4], [4, 5], [5, 6], [6, 7], [6, 8], [7, 9], [8, 10], [9, 11], [10, 12], [11, 3], [10, 4], [9, 5], [9, 6], [8, 7], [12, 9], [11, 10], [12, 11]];
  for (const [x, y] of cr) { sset(s, x, y, C.INK); sset(s, x + 1, y, C.STONE6); }
  for (let k = 0; k < 4; k++) sset(s, 1 + Math.floor(hash2(k, variant, 61) * 13), 12 + Math.floor(hash2(k, variant, 62) * 2), C.KHAKI);
  return s;
}
function genRing(variant, mat) {
  const s = mkSprite(TS, TS + 4), b = genTile(mat, variant, 0, 0, 0), r = (MATS[mat] || MATS[T.STONE]).ramp;
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) sset(s, x, y, sget(b, x, y));
  for (let y = 9; y < 14; y++) { sset(s, 5, y, r[1]); sset(s, 6, y, r[3]); sset(s, 7, y, r[4]); sset(s, 8, y, r[3]); sset(s, 9, y, r[1]); }
  for (let y = 9; y <= 18; y++) for (let x = 1; x <= 13; x++) {
    const d = Math.hypot(x - 7, y - 15);
    if (d >= 3.1 && d <= 4.6) sset(s, x, y, x < 6 ? C.STONE6 : x > 8 ? C.STONE3 : C.STONE5);   // the ring itself is always pale stone
    else if (d > 4.6 && d <= 5.5 && y >= 14) sset(s, x, y, C.INK);
    else if (d < 3.1 && d > 2.3 && y >= 15) sset(s, x, y, C.STONE1);
  }
  for (let x = 0; x < TS; x++) sset(s, x, 14, C.STONE1);
  return s;
}
function genSpike(variant) {
  const s = mkSprite(TS, TS);
  for (let k = 0; k < 3; k++) {
    const x0 = k * 5, tip = 3 + ((k + variant) % 2);
    for (let ly = tip; ly < TS; ly++) {
      const w = Math.floor((ly - tip) / 2.4);
      for (let lx = Math.max(0, 2 - w); lx <= Math.min(4, 2 + w); lx++) {
        let col = lx < 2 ? C.STONE5 : lx > 2 ? C.STONE2 : C.STONE4;
        if (ly === tip) col = C.WHITE;
        if (ly >= TS - 2) col = C.STONE1;
        sset(s, x0 + lx, ly, col);
      }
    }
    sset(s, x0 + 3, TS - 1, C.INK); sset(s, x0 + 4, TS - 1, C.INK);
  }
  return s;
}
function genVine(variant) {
  const s = mkSprite(TS, TS);
  for (let y = 0; y < TS; y++) {
    const x = 7 + Math.round(Math.sin((y + variant * 5) * 0.42) * 1.3);
    sset(s, x, y, C.JUNG3); sset(s, x + 1, y, C.JUNG1); if (y % 6 === 2) sset(s, x, y, C.JUNG5);
  }
  return s;
}
function genRoot(variant) {
  const s = mkSprite(TS, TS + 3);
  for (let y = 0; y < TS + 3; y++) {
    const x = 7 + Math.round(Math.sin((y + variant * 4) * 0.5) * 1.2);
    const w = y < 6 ? 2 : 1;
    for (let i = -w; i <= w; i++) sset(s, x + i, y, i < 0 ? C.BARK3 : i === 0 ? C.BARK2 : C.BARK0);
    if (y % 5 === 1) sset(s, x - 1, y, C.BARK4);
  }
  for (let y = 3; y <= 12; y++) for (let x = 2; x <= 12; x++) {   // a knotted loop the hook can bite
    const d = Math.hypot(x - 7, y - 7.5);
    if (d >= 3.0 && d <= 4.5) sset(s, x, y, x < 7 ? C.BARK4 : x > 7 ? C.BARK2 : C.BARK3);
    else if (d < 3.0 && d > 2.2) sset(s, x, y, C.BARK0);
  }
  return s;
}
function genWall(style, variant) {
  const s = mkSprite(TS, TS), hs = (x, y) => hash2(x + variant * 13, y, style * 41 + 7);
  const set = style === 1 ? [C.STONE0, C.STONE1, C.STONE2, C.STONE3] : style === 2 ? [C.INK, C.INK2, C.BARK0, C.BARK1]
    : style === 3 ? [C.INK, C.STONE0, C.STONE1, C.STONE2] : style === 4 ? [C.INK, C.INK, C.STONE0, C.STONE1]
      : style === 5 ? [C.INK, C.INK2, C.NAVY, C.STONE1] : [C.INK, C.STONE0, C.STONE1, C.STONE2];
  if (style === 2 || style === 5) {
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const n = vnoise(x * 0.33 + variant * 4.1, y * 0.33 + variant * 1.7, style * 9 + 3);
      let col = n > 0.7 ? set[2] : n < 0.26 ? set[0] : set[1];
      if (style === 5 && hash2(x, y, style * 7 + 1) < 0.012) col = C.CRYS0;
      sset(s, x, y, col);
    }
    if (style === 2) for (let y = 0; y < TS; y++) { const x = (variant * 5 + 3 + Math.round(Math.sin(y * 0.5 + variant) * 2)) % TS; sset(s, x, y, C.BARK1); }
    return s;
  }
  const j0 = [2, 8, 12][variant % 3], j1 = [6, 11, 0][(variant + 2) % 3];
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const c0 = y < 8, ly = c0 ? y : y - 9, jx = c0 ? j0 : j1;
    let col = set[1];
    if (y === 8 || x === jx) col = set[0];
    else {
      if (ly === 0) col = set[2];
      if (ly === (c0 ? 7 : 5)) col = set[0];
      if (hs(x >> 2, y >> 2) < 0.16) col = set[2];
      if (hs(x, y) < 0.05) col = set[3];
    }
    sset(s, x, y, col);
  }
  if (style === 6 && variant % 2 === 0) for (let x = 0; x < TS; x++) { sset(s, x, 4, set[0]); if (x % 4 === 1) sset(s, x, 5, set[3]); }
  if (style === 3 || style === 1) for (let x = 0; x < TS; x++) if (hs(x, 99) < 0.3) { sset(s, x, 0, C.JUNG1); if (hs(x, 98) < 0.4) sset(s, x, 1, C.JUNG0); }
  return s;
}

function getTileSprite(type, variant, mask, relief, flags, mat) {
  mat = mat || T.STONE;
  const key = mat * 1048576 + type * 16384 + (flags & 3) * 4096 + variant * 1024 + mask * 64 + relief;
  let s = art.tiles.get(key);
  if (!s) {
    if (type === T.PLAT) s = genPlat(variant, flags & 1, mat);
    else if (type === T.STAIR_R) s = genStair(1, variant, flags & 1, mat);
    else if (type === T.STAIR_L) s = genStair(-1, variant, flags & 1, mat);
    else if (type === T.BREAK) s = genBreak(variant, mat);
    else if (type === T.CRUMBLE) s = genCrumble(variant);
    else if (type === T.RING) s = genRing(variant, mat);
    else if (type === T.SPIKE) s = genSpike(variant);
    else if (type === T.VINE) s = genVine(variant);
    else if (type === T.ROOT) s = genRoot(variant);
    else if (type === T.GATE) s = mkSprite(TS, TS);
    else s = genTile(type, variant, mask, relief, flags);
    art.tiles.set(key, s);
  }
  return s;
}
function getWallSprite(style, variant) {
  const key = style * 8 + variant;
  let s = art.walls.get(key);
  if (!s) { s = genWall(style, variant); art.walls.set(key, s); }
  return s;
}

// ---- foliage clumps (travelling-wave leaves) ---------------------------------
function genClump(variant, rad) {
  const w = rad * 2 + 5, h = rad * 2 + 5, s = mkSprite(w, h), c = rad + 2;
  const blobs = [];
  const n = 4 + (variant % 3);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + variant * 1.7, d = rad * (0.35 + 0.3 * hash2(i, variant, 5));
    blobs.push([c + Math.cos(a) * d, c + Math.sin(a) * d * 0.7, rad * (0.45 + 0.25 * hash2(i, variant, 6))]);
  }
  blobs.push([c, c, rad * 0.75]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let inside = false, topEdge = 99;
    for (const b of blobs) {
      const dx = x - b[0], dy = y - b[1], q = b[2] * b[2] - dx * dx - dy * dy;
      if (q >= 0) { inside = true; topEdge = Math.min(topEdge, y - (b[1] - Math.sqrt(q))); }
    }
    if (!inside) continue;
    const hh = hash2(x + variant * 7, y, 23), d = topEdge;
    let col = C.JUNG3;
    if (d < 1) col = hh < 0.5 ? C.JUNG6 : C.JUNG5;
    else if (d < rad * 0.55) col = hh < 0.3 ? C.JUNG5 : hh > 0.85 ? C.JUNG3 : C.JUNG4;
    else if (d < rad * 1.1) col = hh < 0.2 ? C.JUNG4 : hh > 0.8 ? C.JUNG2 : C.JUNG3;
    else col = hh < 0.3 ? C.JUNG3 : hh > 0.7 ? C.JUNG1 : C.JUNG2;
    if ((x + y * 2 + variant) % 7 === 0 && d > 1 && d < rad) col = col === C.JUNG2 ? C.JUNG1 : C.JUNG2;   // leaf-shadow strokes
    sset(s, x, y, col);
  }
  return s;
}

// ---- small hand-drawn sprites --------------------------------------------------
function artInit() {
  const A = art.spr;
  A.grass = [0, 1, 2].map(v => rowsSpr([
    v === 0 ? ['..J..j...', '..j..J.j.', '.jJ.jJj.j', 'jJjhjJjhj'] : v === 1 ? ['.j...J..', '.J.j.j..', 'jJ.J.Jj.', 'JjhjJhj.'] : ['...J...j.', '.j.J..jJ.', '.Jj.J.jH.', 'jJhjJjhj'],
  ]));
  A.fern = [0, 1].map(v => rowsSpr([
    v === 0 ? ['....J......', '..jJ..jJ...', '.jH..jH..j.', 'jH..jH..jH.', 'Jh.jh..jh..', '.hJ.h..h...', '..hJ.h.....', '...hJ......']
      : ['.....J.....', '...jJ.jJ...', '..jH..jH...', '.jH..jH....', '.hJ..hJ....', '..hJ.h.....', '...hJ......', '....h......'],
  ]));
  A.flower = [0, 1].map(v => rowsSpr(v === 0 ? ['.i.', 'iPi', '.i.', '.j.', '.j.', 'jJ.'] : ['.w.', 'wYw', '.w.', '.j.', 'jJ.']));
  A.mossHang = [0, 1, 2].map(v => rowsSpr([
    v === 0 ? ['hHjhHjhHjhHjhHh', '.h..h..h..h..h.', '.h.....h..h....', '.......h.......']
      : v === 1 ? ['HjhHjhHjhHjhHjh', 'h..h..h..h..h..', 'h..h.....h.....', 'h.....h........', '......h........']
        : ['jhHjhHjhHjhHjhH', '..h..h..h..h...', '..h.....h......'],
  ]));
  A.rootHang = [0, 1, 2].map(v => rowsSpr([
    v === 0 ? ['.oR.', '.oR.', '..o.', '..oR', '..o.', '.o..', '.o..', '..o.'] : v === 1 ? ['oR..', 'oR..', '.oR.', '.o..', '..o.', '..oR', '...o', '...o'] : ['.oR.', '.oR.', '.oR.', '..o.', '..oR', '...o'],
  ]));
  A.mush = rowsSpr(['.TT.', 'TTTT', 'tTTt', '.t..', '.t..', '.t..']);
  A.mush2 = rowsSpr(['.T..', 'TTT.', '.tT.', '.t..', '.t..']);
  A.rubble = [0, 1].map(v => rowsSpr(v === 0 ? ['..f...', '.feec.', 'fecddc', 'cdddcb'] : ['.f..', 'fec.', 'cdcb']));
  A.lamp = rowsSpr([
    '..fff..', '.feeeF.', 'cdeFFec', 'cdYwwdc', 'cdYwwdc', 'cdeFFec', '.ccdc..', '..cd...', '..cd...', '..cd...', '.ccdc..', 'ccccccc',
  ]);
  A.brazier = rowsSpr(['.O..O..O.', 'O..O..O..', 'ooooooooo', 'oyyyyyyyo', '.OyyyyyO.', '..ooooo..', '...oOo...', '...oOo...', '..ooOoo..', '.ooooooo.']);
  A.flame = [0, 1, 2, 3].map(f => rowsSpr([
    f === 0 ? ['...z....', '..zz....', '..zYz...', '.zzYYz..', '.zYwwYz.', 'zYYwwYYz', 'zYwwwwYz', '.zYwwYz.']
      : f === 1 ? ['....z...', '...zz...', '..zYz...', '.zzYYz..', '.zYwwYz.', 'zzYwwYzz', 'zYYwwYYz', '.zYwwYz.']
        : f === 2 ? ['..z.....', '..zz.z..', '..zYzz..', '.zzYYz..', 'zzYwwYzz', 'zYYwwYYz', '.zYwwYz.', '..zzzz..']
          : ['...z....', '...zz...', '..zzY...', '.zzYYz..', '.zYwwYzz', 'zzYwwYYz', 'zYYwwYYz', '.zzYYzz.'],
  ]));
  A.window = rowsSpr([
    '..bbbbb..', '.bZZZZZb.', 'bZZZZZZZb', 'bZZZZZZZb', 'bZZZZZZZb', 'bZZZZZZZb', 'bZZZZZZZb', 'bZZZZZZZb', 'bZZZZZZZb', 'bbbbbbbbb', 'ccccccccc', '.bbbbbbb.',
  ]);
  A.bell = rowsSpr([
    '...y...', '..yy...', '.yYYy..', '.yYYy..', 'yYYYYy.', 'yYYYYy.', 'yYYYYy.', 'yYYyYy.', 'yyyyyyy', 'ooooooo',
  ]);
  A.lever = [0, 1].map(f => rowsSpr(f === 0 ? ['.O......', '.O......', '..O.....', '..O.....', '...O....', '...cO...', '..cdec..', '.cdeeec.', 'ccccccc.']
    : ['......O.', '......O.', '.....O..', '.....O..', '....O...', '...Oc...', '..cedc..', '.cdeeec.', 'ccccccc.']));
  A.shrine = [0, 1].map(f => rowsSpr([
    '....fffff....', '...feeeeeF...', '...fedddde...', f === 0 ? '...fedTTde...' : '...fedtTde...', f === 0 ? '...fedTTde...' : '...fedTtte...', '...fedddde...',
    '...fcddddc...', '....cdddc....', '....cdddc....', '....cdddc....', '....cdddc....', '...ccdddcc...', '..cddddddde..', '.cdeeeeeeedc.', 'ccccccccccccc',
  ]));
  A.shard = rowsSpr(['..W..', '.WVW.', 'WVvVW', 'WVvVW', '.VvV.', '..v..']);
  A.relic = rowsSpr([
    '..fFf..', '.fTTTF.', 'fTwwwTf', 'fTwTwTf', 'fTwwwTf', '.fTTTF.', '..fFf..', '...y...', '..yYy..', '...y...',
  ]);
  A.plume = rowsSpr([
    '.....ww.', '....wwm.', '...wwm..', '..wwm...', '.Twmm...', 'TTwm....', 'Tww.....', '.TT.....', '..T.....',
  ]);
  A.chain = rowsSpr(['c', 'b', 'c', 'b', 'c', 'b', 'c']);
  A.leaf = rowsSpr(['jJ.', 'jHh', '.h.']);
  A.leaf2 = rowsSpr(['.Jj', 'hHj', '.h.']);
  A.crystal = [1, 2, 3].map(sz => {
    const s = mkSprite(9 + sz * 6, 8 + sz * 7);
    const spikes = sz === 1 ? [[7, 12, 3, 7], [11, 12, 2, 4]] : sz === 2 ? [[6, 17, 3, 10], [11, 17, 4, 14], [16, 17, 3, 8]] : [[6, 22, 4, 13], [12, 22, 5, 20], [19, 22, 4, 15], [24, 22, 3, 9]];
    for (const [cx, by, hw, hgt] of spikes) for (let y = 0; y < hgt; y++) {
      const w = Math.max(0, Math.round(hw * (y / hgt)));
      for (let x = -w; x <= w; x++) {
        const col = x < -w * 0.3 ? C.CRYS2 : x > w * 0.4 ? C.CRYS0 : C.CRYS1;
        sset(s, cx + x, by - hgt + y, y < 2 ? C.WHITE : col);
      }
      sset(s, cx - w, by - hgt + y, C.INK); sset(s, cx + w + 1, by - hgt + y, C.INK);
    }
    return s;
  });
  for (let v = 0; v < 6; v++) for (const rad of [5, 8, 12]) art.leaf.push(genClump(v, rad));
}
