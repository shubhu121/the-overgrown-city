// ============================================================================
// WORLD RENDER — back walls, tiles, auto-placed edge decoration, props (pillars,
// lamps, braziers, windows, carved panels, banners, crystals, roots), vines and
// grapple rings. Everything is snapped to the pixel grid.
// ============================================================================
function opaqueTile(t) { return t === T.STONE || t === T.EARTH || t === T.CRYS || t === T.TEMPLE || t === T.VAULT || t === T.ROCK || t === T.BREAK || t === T.CRUMBLE || t === T.RING; }
function softTile(t) { return t === T.EMPTY || t === T.VINE || t === T.ROOT || t === T.WATER || t === T.PLAT || t === T.GATE || t === T.SPIKE || t === T.STAIR_L || t === T.STAIR_R; }

function genPillar(h, broken, style, wet) {
  const key = 'pillar_' + h + '_' + broken + '_' + style + '_' + wet;
  if (art.spr[key]) return art.spr[key];
  const w = 13, s = mkSprite(w, h + 2);
  const r = style === 'temple' ? MATS[T.TEMPLE].ramp : MATS[T.STONE].ramp;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = r[3];
    if (y >= h - 4) { if (x < 1 || x > w - 2) continue; c = y === h - 4 ? r[5] : x < 3 ? r[4] : x > w - 4 ? r[2] : r[3]; }
    else if (y < 4 && !broken) { if (x < 1 || x > w - 2) continue; c = y === 0 ? r[6] : x < 3 ? r[5] : x > w - 4 ? r[2] : r[4]; }
    else {
      if (x < 2 || x > w - 3) continue;
      const fl = (x - 2) % 3;
      c = fl === 0 ? r[4] : fl === 1 ? r[3] : r[2];
      if (broken && y < 3 + hash2(x, h, 5) * 8) continue;
      if (hash2(x, y >> 2, h) < 0.06) c = r[1];
      if (hash2(x, y, h + 3) < 0.02) c = r[5];
    }
    if (wet && y > h - 12) c = c === r[5] || c === r[6] ? r[3] : c === r[4] ? r[2] : r[1];
    sset(s, x, y, c);
  }
  art.spr[key] = s;
  return s;
}
function genPanel(kind) {
  const key = 'panel_' + kind;
  if (art.spr[key]) return art.spr[key];
  const s = mkSprite(30, 30);
  for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) {
    const e = Math.min(x, 29 - x, y, 29 - y);
    let c = e === 0 ? C.STONE2 : e === 1 ? C.STONE1 : C.STONE2;
    if (e === 0 && (x === 0 || y === 0)) c = C.STONE3;
    if (e === 0 && (x === 29 || y === 29)) c = C.STONE0;
    sset(s, x, y, c);
  }
  const carve = (x, y) => { if (x < 2 || y < 2 || x > 27 || y > 27) return; sset(s, x, y, C.STONE0); if (y + 1 <= 27 && sget(s, x, y + 1) !== C.STONE0) sset(s, x, y + 1, C.STONE4); };
  if (kind === 1) for (let y = 2; y < 28; y++) for (let x = 2; x < 28; x++) { const d = Math.min(x - 2, 27 - x, y - 2, 27 - y); if (d % 4 === 1) carve(x, y); }
  else if (kind === 2) {
    for (let y = 5; y < 25; y += 7) for (let x = 2; x < 28; x++) { const k = (x - 2) % 8, yy = y + (k < 4 ? k : 7 - k); carve(x, yy); carve(x, yy + 1); }
  } else {
    for (let y = 2; y < 28; y++) for (let x = 2; x < 28; x++) { const k = Math.abs(x - 14.5), st = Math.floor((y - 2) / 4); if (Math.abs(k - (11 - st * 2)) < 1) carve(x, y); }
    for (let x = 2; x < 28; x++) { carve(x, 26); carve(x, 3); }
  }
  art.spr[key] = s;
  return s;
}

function prepRoom(r) {
  if (r.art) return r.art;
  const A = { info: new Uint8Array(r.gw * r.gh * 5), top: [], bot: [], bush: [], canopy: [], chains: [], leaves: [], mat: MATOF[r.biome] || T.STONE };
  const mossy = r.biome === 'canopy' || r.biome === 'court';
  const tx0 = r.gx * CW, ty0 = r.gy * CH;
  const wet = (x, y) => r.waters.some(w => x + TS > w.x0 - TS && x < w.x1 + TS && y + TS > w.y && y < w.y + w.depth + TS);
  for (let j = 0; j < r.gh; j++) for (let i = 0; i < r.gw; i++) {
    const gx = tx0 + i, gy = ty0 + j, idx = gy * GW + gx, t = tmap[idx], k = (j * r.gw + i) * 5;
    A.info[k] = t; A.info[k + 3] = wmap[idx]; A.info[k + 4] = A.mat;
    if (t === T.EMPTY || t === T.GATE || t === T.WATER) continue;
    const mask = (softTile(tileAt(gx, gy - 1)) ? 1 : 0) | (softTile(tileAt(gx, gy + 1)) ? 4 : 0) | (softTile(tileAt(gx, gy - 1)) ? 0 : 0);
    const m2 = (softTile(tileAt(gx + 1, gy)) ? 2 : 0) | (softTile(tileAt(gx - 1, gy)) ? 8 : 0);
    const M = mask | m2, variant = Math.floor(hash2(gx, gy, 11) * 4);
    const isStone = t === T.STONE || t === T.TEMPLE || t === T.VAULT;
    const relief = (isStone && !(M & 1) && !(M & 4)) ? vmap[idx] : 0;
    const flags = ((mossy && (t === T.STONE || t === T.PLAT || t === T.STAIR_L || t === T.STAIR_R)) ? 1 : 0) | ((M & 1) && wet(gx * TS, gy * TS) ? 2 : 0);
    A.info[k + 1] = variant * 16 + M; A.info[k + 2] = relief * 4 + flags;
    const x = gx * TS, y = gy * TS, h = hash2(gx, gy, 21), h2 = hash2(gx, gy, 22);
    if (opaqueTile(t) && (M & 1) && t !== T.ROCK) {
      if (mossy) {
        if (h < 0.26) A.top.push({ x: x + Math.floor(h2 * 6), y, s: art.spr.grass[Math.floor(h2 * 3) % 3] });
        else if (h < 0.36) A.top.push({ x: x + Math.floor(h2 * 5), y, s: art.spr.fern[Math.floor(h2 * 2) % 2] });
        else if (h < 0.43) A.top.push({ x: x + 3 + Math.floor(h2 * 6), y, s: art.spr.flower[Math.floor(h2 * 2) % 2] });
        else if (h < 0.58) A.bush.push({ x: x + 7, y: y + 3, v: Math.floor(h2 * 6) * 3 + (h2 < 0.5 ? 0 : 1), ph: Math.floor(h2 * 8) });
      } else if (r.biome === 'tunnel') { if (h < 0.10) A.top.push({ x: x + 2 + Math.floor(h2 * 8), y, s: h2 < 0.5 ? art.spr.mush : art.spr.mush2, glow: 1 }); }
      else if (r.biome === 'flooded') { if (h < 0.16) A.top.push({ x: x + Math.floor(h2 * 6), y, s: art.spr.grass[Math.floor(h2 * 3) % 3] }); }
      else if (r.biome === 'crystal') { if (h < 0.13) A.top.push({ x: x + 2, y, s: art.spr.crystal[0], glow: 2 }); }
      else if (h < 0.08) A.top.push({ x: x + 2 + Math.floor(h2 * 7), y, s: art.spr.rubble[Math.floor(h2 * 2) % 2] });
    }
    if (opaqueTile(t) && (M & 4) && t !== T.ROCK) {
      if (r.biome === 'tunnel') { if (h < 0.24) A.bot.push({ x: x + 3 + Math.floor(h2 * 5), y: y + TS, s: art.spr.rootHang[Math.floor(h2 * 3) % 3] }); }
      else if (r.biome === 'crystal') { if (h < 0.13) A.bot.push({ x: x + 2, y: y + TS, s: art.spr.crystal[0], up: 1, glow: 2 }); }
      else if (h < 0.2) A.bot.push({ x, y: y + TS, s: art.spr.mossHang[Math.floor(h2 * 3) % 3] });
    }
    if (t === T.RING && softTile(tileAt(gx, gy - 1))) {
      let n = 0; while (n < 9 && softTile(tileAt(gx, gy - 1 - n))) n++;
      if (n > 0) A.chains.push({ x: x + 7, y0: y, y1: y - n * TS, root: 0 });
    }
    if (t === T.ROOT) {
      let n = 0; while (n < 12 && softTile(tileAt(gx, gy - 1 - n))) n++;
      A.chains.push({ x: x + 7, y0: y + 2, y1: y - n * TS, root: 1 });
    }
    if (t === T.VINE) for (let q = 0; q < 2; q++) A.leaves.push({ x: x + 5 + Math.floor(hash2(gx, gy * 2 + q, 31) * 5), y: y + 2 + q * 7 + Math.floor(hash2(gx, gy * 2 + q, 32) * 4), v: (gx + gy + q) % 2, ph: (gx * 3 + gy) % 8 });
  }
  if (mossy) {
    for (let x = 4; x < r.gw * TS; x += 11) {
      const h = hash2(x, r.idx, 41);
      A.canopy.push({ x: r.x0 + x, y: r.y0 - 8 + Math.floor(h * 16), v: Math.floor(h * 60) % 6 * 3 + (h < 0.5 ? 2 : 1), ph: Math.floor(h * 8) });
    }
  }
  r.art = A;
  return A;
}

function drawProps(room, cam, t, layer) {
  const cx0 = Math.round(cam.x), cy0 = Math.round(cam.y), A = room.art;
  for (const d of room.decos) {
    const sx = d.x - cx0, sy = d.y - cy0;
    if (sx < -60 || sx > W + 60 || sy < -120 || sy > H + 280) continue;
    if (d.kind === 'pillar') { if (layer === 0) spr(genPillar(d.h * TS, d.broken, d.temple, d.wet), sx - 6, sy - d.h * TS - 1); }
    else if (d.kind === 'window') { if (layer === 0) spr(art.spr.window, sx - 4, sy - 12); }
    else if (d.kind === 'relief') { if (layer === 0) spr(genPanel(d.kind2 || d.k || 1), sx - 15, sy - 29); }
    else if (d.kind === 'lamp') { if (layer === 1) spr(art.spr.lamp, sx - 3, sy - 12); }
    else if (d.kind === 'brazier') {
      if (layer === 1) { spr(art.spr.brazier, sx - 4, sy - 10); spr(art.spr.flame[Math.floor(t * 10 + d.x) % 4], sx - 4, sy - 18); }
    } else if (d.kind === 'crystal') {
      if (layer === 1) {
        const s = art.spr.crystal[d.s - 1];
        if (d.up) { for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const c = sget(s, x, s.h - 1 - y); if (c !== 255) px(sx - (s.w >> 1) + x, sy + y, c); } }
        else spr(s, sx - (s.w >> 1), sy - s.h);
        if ((Math.floor(t * 5) + d.x) % 9 === 0) px(sx - 1 + (Math.floor(t * 3) % 3), sy - (d.up ? 3 : s.h - 4), C.WHITE);
      }
    } else if (d.kind === 'mush') { if (layer === 1) spr(art.spr.mush, sx - 2, sy - 6); }
    else if (d.kind === 'root') {
      if (layer === 0) for (let i = 0; i < d.len; i++) {
        const x = sx + Math.round(Math.sin(i * 0.19 + d.x) * 2.2), y = sy + i;
        px(x, y, C.BARK2); px(x + 1, y, C.BARK1); if (i % 9 === 4) { px(x - 1, y, C.BARK3); px(x - 2, y + 1, C.BARK3); }
      }
    } else if (d.kind === 'banner' && layer === 0) {
      vline(sx, sy - 24, 24, C.BARK1); vline(sx + 1, sy - 24, 24, C.BARK0); px(sx, sy - 25, C.BARK3); px(sx + 1, sy - 25, C.BARK3);
    }
  }
  if (layer === 0) for (const c of A.chains) {
    const sx = c.x - cx0;
    if (sx < -4 || sx > W + 4) continue;
    for (let y = c.y1; y < c.y0; y++) {
      const k = (y - c.y1) & 1;
      if (c.root) { px(sx - 1, y - cy0, C.BARK2); px(sx, y - cy0, C.BARK3); px(sx + 1, y - cy0, C.BARK0); }
      else { px(sx + (k ? 0 : -1), y - cy0, C.STONE3); px(sx + (k ? 1 : 0), y - cy0, C.STONE1); }
    }
  }
}

function drawWorld(room, cam, t) {
  const A = prepRoom(room);
  const cx0 = Math.round(cam.x), cy0 = Math.round(cam.y);
  const tx0 = room.gx * CW, ty0 = room.gy * CH;
  const i0 = Math.max(0, Math.floor(cx0 / TS) - tx0), i1 = Math.min(room.gw - 1, Math.floor((cx0 + W) / TS) - tx0);
  const j0 = Math.max(0, Math.floor(cy0 / TS) - ty0), j1 = Math.min(room.gh - 1, Math.floor((cy0 + H) / TS) - ty0);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = (j * room.gw + i) * 5, ws = A.info[k + 3];
    if (ws && !opaqueTile(A.info[k])) spr(getWallSprite(ws, (i * 7 + j * 13) & 3), (tx0 + i) * TS - cx0, (ty0 + j) * TS - cy0);
  }
  drawProps(room, cam, t, 0);
  for (const b of A.bot) { const sx = b.x - cx0, sy = b.y - cy0; if (sx > -20 && sx < W + 20 && sy > -20 && sy < H + 20) { if (b.up) { for (let y = 0; y < b.s.h; y++) for (let x = 0; x < b.s.w; x++) { const c = sget(b.s, x, b.s.h - 1 - y); if (c !== 255) px(sx + x, sy + y, c); } } else spr(b.s, sx, sy); } }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = (j * room.gw + i) * 5, tp = A.info[k];
    if (tp === T.EMPTY || tp === T.GATE) continue;
    let sx = (tx0 + i) * TS - cx0, sy = (ty0 + j) * TS - cy0;
    if (tp === T.CRUMBLE) { const st = cst[(ty0 + j) * GW + tx0 + i]; if (st === 2) continue; if (st === 1) { sx += ((Math.floor(t * 30) + i) & 1) ? 1 : -1; sy += (Math.floor(t * 30) & 2) ? 1 : 0; } }
    spr(getTileSprite(tp, A.info[k + 1] >> 4, A.info[k + 1] & 15, A.info[k + 2] >> 2, A.info[k + 2] & 3, A.info[k + 4]), sx, sy);
  }
  for (const l of A.leaves) {
    const sx = l.x - cx0, sy = l.y - cy0;
    if (sx < -8 || sx > W + 8 || sy < -8 || sy > H + 8) continue;
    const dx = swayOffset(l.x + l.y * 2, t, l.ph);
    spr(l.v ? art.spr.leaf2 : art.spr.leaf, sx + dx, sy);
  }
  drawProps(room, cam, t, 1);
  for (const b of A.top) { const sx = b.x - cx0, sy = b.y - cy0; if (sx > -20 && sx < W + 20 && sy > -20 && sy < H + 20) spr(b.s, sx, sy - b.s.h); }
  for (const b of A.bush) {
    const sx = b.x - cx0, sy = b.y - cy0;
    if (sx < -30 || sx > W + 30 || sy < -30 || sy > H + 30) continue;
    const s = art.leaf[b.v], dx = swayOffset(b.x, t, b.ph);
    spr(s, sx - (s.w >> 1) + dx, sy - s.h + 4 - (Math.abs(dx) > 1 ? 1 : 0));
  }
  for (const b of A.canopy) {
    const sx = b.x - cx0, sy = b.y - cy0;
    if (sx < -30 || sx > W + 30) continue;
    const s = art.leaf[b.v], dx = swayOffset(b.x, t, b.ph);
    spr(s, sx - (s.w >> 1) + dx, sy - (s.h >> 1) - (Math.abs(dx) > 1 ? 1 : 0));
  }
}
