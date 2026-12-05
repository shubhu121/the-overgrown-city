// ============================================================================
// WORLD — one global tile grid (15 px tiles), about twenty connected rooms,
// collision queries, and the room builder with every gap / ledge / shaft
// declared as a checkable section.
// ============================================================================
const T = {
  EMPTY: 0, STONE: 1, EARTH: 2, CRYS: 3, TEMPLE: 4, VAULT: 5, ROCK: 6, PLAT: 7,
  STAIR_L: 8, STAIR_R: 9, BREAK: 10, CRUMBLE: 11, RING: 12, SPIKE: 13, GATE: 14,
  VINE: 15, ROOT: 16, WATER: 17,
};
const GW = 8 * CW, GH = 7 * CH;                 // world size in tiles (8 x 7 screens)
const WORLD_W = GW * TS, WORLD_H = GH * TS;
const tmap = new Uint8Array(GW * GH).fill(T.ROCK);   // collision / terrain
const wmap = new Uint8Array(GW * GH);                // back-wall style (0 = open to the parallax)
const vmap = new Uint8Array(GW * GH);                // art variant / relief id
const rmap = new Uint8Array(GW * GH);                // room index
const gmap = new Uint8Array(GW * GH).fill(255);      // gate index for GATE tiles
const cst = new Uint8Array(GW * GH);                 // crumble state: 0 solid, 1 shaking, 2 gone
const ctm = new Uint16Array(GW * GH);                // crumble timer
const rooms = [], gates = [], anchors = [], vines = [], waters = [], spawns = [], sections = [],
  lights = [], decos = [], waterfalls = [];
let playerSpawn = null;
const MATOF = { canopy: T.STONE, court: T.STONE, ruin: T.STONE, flooded: T.STONE, tunnel: T.EARTH, crystal: T.CRYS, temple: T.TEMPLE, vault: T.VAULT };

// ---- collision ---------------------------------------------------------------
function tileAt(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= GW || ty >= GH) return T.ROCK;
  return tmap[ty * GW + tx];
}
function solidAt(x, y) {
  const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
  if (tx < 0 || ty < 0 || tx >= GW || ty >= GH) return true;
  const idx = ty * GW + tx, t = tmap[idx];
  if (t === T.EMPTY || t === T.VINE || t === T.ROOT || t === T.WATER || t === T.PLAT) return false;   // one-way platforms only catch feet from above
  if (t === T.STAIR_R || t === T.STAIR_L) {
    const lx = x - tx * TS, ly = y - ty * TS;
    const s = t === T.STAIR_R ? Math.floor(lx / 5) : 2 - Math.floor(lx / 5);
    return ly >= TS - (s + 1) * 5;
  }
  if (t === T.GATE) return !gates[gmap[idx]].open;
  if (t === T.CRUMBLE) return cst[idx] !== 2;
  if (t === T.SPIKE) return y - ty * TS >= 10;
  return true;
}
const EPS = 1e-6;
function boxHits(x, y, w, h) {               // box: centre x, feet y
  const x0 = Math.floor(x - w / 2 + EPS), x1 = Math.ceil(x + w / 2 - EPS) - 1;
  const y0 = Math.floor(y - h + EPS), y1 = Math.ceil(y - EPS) - 1;
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) if (solidAt(xx, yy)) return true;
  return false;
}
function platTop(x, w, y0, y1) {             // y of the first one-way platform crossed falling from y0 to y1
  const x0 = Math.floor(x - w / 2 + EPS), x1 = Math.ceil(x + w / 2 - EPS) - 1;
  const ty0 = Math.floor((y0 - 1) / TS), ty1 = Math.floor(y1 / TS);
  for (let ty = ty0; ty <= ty1; ty++) {
    const top = ty * TS;
    if (top < y0 - EPS || top > y1 + EPS) continue;
    if (ty < 0 || ty >= GH) continue;
    for (let xx = x0; xx <= x1; xx++) {
      const tx = Math.floor(xx / TS);
      if (tx < 0 || tx >= GW) continue;
      if (tmap[ty * GW + tx] === T.PLAT) return top;
    }
  }
  return -1;
}
function moveBox(e, dx, dy) {                 // e: {x, y, w, h, vx, vy, onGround, dropThrough}
  e.hitWall = 0; e.hitCeil = false; e.landed = false;
  if (dx !== 0) {
    const nx = e.x + dx;
    if (!boxHits(nx, e.y, e.w, e.h)) e.x = nx;
    else {
      let up = 0;
      const maxUp = e.onGround ? MOVE.STEP_UP : MOVE.LEDGE_NUDGE;
      for (let i = 1; i <= maxUp; i++) if (!boxHits(nx, e.y - i, e.w, e.h)) { up = i; break; }
      if (up) { e.x = nx; e.y -= up; }
      else {
        const s = dx > 0 ? 1 : -1, n = Math.floor(Math.abs(dx));
        for (let i = 0; i < n; i++) { if (!boxHits(e.x + s, e.y, e.w, e.h)) e.x += s; else break; }
        e.hitWall = s; e.vx = 0;
      }
    }
  }
  if (dy !== 0) {
    const ny = e.y + dy;
    if (dy > 0) {
      const blocked = boxHits(e.x, ny, e.w, e.h);
      const pt = e.dropThrough ? -1 : platTop(e.x, e.w, e.y, ny);
      if (blocked || pt >= 0) {
        let ly = blocked ? Math.floor(ny) : pt, guard = 0;
        if (blocked) while (boxHits(e.x, ly, e.w, e.h) && guard++ < 14) ly -= 1;
        if (blocked && pt >= 0 && pt < ly) ly = pt;
        e.y = ly; e.landed = true; e.vy = 0;
      } else e.y = ny;
    } else if (!boxHits(e.x, ny, e.w, e.h)) e.y = ny;
    else {
      let ly = Math.ceil(ny), guard = 0;
      while (boxHits(e.x, ly, e.w, e.h) && guard++ < 14) ly += 1;
      e.y = ly; e.hitCeil = true; e.vy = 0;
    }
  }
}
function groundAt(x, y, w, h, dropThrough) {  // is there support directly under the feet?
  if (boxHits(x, y + 1, w, h)) return true;
  return !dropThrough && platTop(x, w, y, y + 1) >= 0;
}
function roomIndexAt(x, y) {
  const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
  if (tx < 0 || ty < 0 || tx >= GW || ty >= GH) return -1;
  return rmap[ty * GW + tx];
}

// ---- room builder --------------------------------------------------------------
function buildWorld() {
  let cur = null, M = T.STONE;
  const X = x => (cur.gx * CW + x) * TS, Y = y => (cur.gy * CH + y) * TS;
  const set = (x, y, t) => {
    const tx = cur.gx * CW + x, ty = cur.gy * CH + y;
    if (tx < 0 || ty < 0 || tx >= GW || ty >= GH) return;
    tmap[ty * GW + tx] = t;
  };
  const fill = (x, y, w, h, t = M) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, t); };
  const erase = (x, y, w, h) => fill(x, y, w, h, T.EMPTY);
  const plat = (x, y, w) => fill(x, y, w, 1, T.PLAT);
  const stairR = (x, y, n) => { for (let i = 0; i < n; i++) set(x + i, y - i, T.STAIR_R); };
  const stairL = (x, y, n) => { for (let i = 0; i < n; i++) set(x + i, y + i, T.STAIR_L); };
  const room = (id, name, gx, gy, gw, gh, biome, o) => {
    cur = Object.assign({ idx: rooms.length, id, name, gx, gy, gw: gw * CW, gh: gh * CH, biome, music: biome }, o || {});
    M = MATOF[biome] || T.STONE;                      // terrain material of this room
    cur.x0 = gx * W; cur.y0 = gy * H; cur.x1 = cur.x0 + gw * W; cur.y1 = cur.y0 + gh * H;
    rooms.push(cur);
    for (let ty = cur.gy * CH; ty < (cur.gy + gh) * CH; ty++)
      for (let tx = cur.gx * CW; tx < (cur.gx + gw) * CW; tx++) rmap[ty * GW + tx] = cur.idx;
    erase(0, 0, cur.gw, cur.gh);
    return cur;
  };
  const wall = (x, y, w, h, style) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const tx = cur.gx * CW + i, ty = cur.gy * CH + j;
      if (tx >= 0 && ty >= 0 && tx < GW && ty < GH) wmap[ty * GW + tx] = style;
    }
  };
  const ring = (x, y) => { set(x, y, T.RING); anchors.push({ x: X(x) + 7, y: Y(y) + 17, kind: 'ring', room: cur.idx }); };
  const root = (x, y) => { set(x, y, T.ROOT); anchors.push({ x: X(x) + 7, y: Y(y) + 7, kind: 'root', room: cur.idx }); };
  const vine = (x, y, h) => { fill(x, y, 1, h, T.VINE); vines.push({ x: X(x), y0: Y(y), y1: Y(y + h), room: cur.idx }); };
  const brk = (x, y, w, h) => fill(x, y, w, h, T.BREAK);
  const crm = (x, y, w) => fill(x, y, w, 1, T.CRUMBLE);
  const spike = (x, y, w) => fill(x, y, w, 1, T.SPIKE);
  const gate = (id, x, y, w, h, kind, open) => {
    const g = { id, idx: gates.length, kind, open: !!open, tiles: [], x0: X(x), y0: Y(y), w: w * TS, h: h * TS, anim: open ? 1 : 0, room: cur.idx };
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      set(i, j, T.GATE);
      const idx = (cur.gy * CH + j) * GW + cur.gx * CW + i;
      gmap[idx] = g.idx; g.tiles.push(idx);
    }
    gates.push(g);
    return g;
  };
  const water = (x0, x1, surfY, depth) => waters.push({ x0: X(x0), x1: X(x1), y: Y(0) + surfY, depth, room: cur.idx });
  const waterfall = (x, y0, y1) => waterfalls.push({ x: X(x), y0: Y(y0), y1: Y(0) + y1, room: cur.idx });
  const ent = (type, x, y, o) => { const e = Object.assign({ type, x: X(x) + 7, y: Y(y) + TS, room: cur.idx }, o || {}); spawns.push(e); return e; };
  const spawn = (x, y) => { playerSpawn = ent('player', x, y); };
  const shrine = (x, y) => ent('shrine', x, y);
  const deco = (kind, x, y, o) => { const d = Object.assign({ kind, x: X(x) + 7, y: Y(y) + TS, room: cur.idx }, o || {}); decos.push(d); return d; };
  const light = (x, y, r, kind, o) => { const l = Object.assign({ x: X(x) + 7, y: Y(y) + 7, r, kind: kind || 0, room: cur.idx }, o || {}); lights.push(l); return l; };
  const lamp = (x, y) => { deco('lamp', x, y); light(x, y - 0.55, 30, 0, { src: 'lamp' }); };
  const brazier = (x, y) => { deco('brazier', x, y); light(x, y - 0.8, 38, 0, { src: 'fire', flick: 1 }); };
  const win = (x, y) => { deco('window', x, y); light(x, y - 0.5, 30, 0, { src: 'window' }); };
  const relief = (x, y, w, h, kind) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const tx = cur.gx * CW + x + i, ty = cur.gy * CH + y + j;
      if (tx >= 0 && ty >= 0 && tx < GW && ty < GH) vmap[ty * GW + tx] = kind;
    }
  };
  const resolve = p => {
    if (typeof p[0] === 'string') { const r = rooms.find(q => q.id === p[0]); return [r.gx * CW + p[1], r.gy * CH + p[2]]; }
    return [cur.gx * CW + p[0], cur.gy * CH + p[1]];
  };
  const sec = (name, a, b, need, o) => {
    // endpoints may name another room ('R18', x, y); they are resolved once every room exists
    sections.push(Object.assign({ name, need, room: cur.idx, roomA: cur, a, b }, o || {}));
  };

  // ---------------- R01 CANOPY LANDING (start) ----------------
  room('R01', 'CANOPY LANDING', 0, 1, 2, 1, 'canopy');
  fill(0, 0, 1, 18);
  fill(1, 15, 63, 3); erase(10, 15, 4, 3);
  fill(30, 13, 15, 5); fill(45, 12, 19, 6);
  fill(1, 4, 5, 1); fill(1, 5, 1, 4); fill(1, 9, 5, 2); ring(5, 4);
  spawn(16, 14); shrine(22, 14);
  ent('beetle', 38, 12); ent('shard', 2, 8);
  deco('pillar', 27, 14, { h: 6 }); deco('pillar', 34, 12, { h: 3, broken: 1 });
  lamp(19, 14); lamp(50, 11);
  deco('swing', 52, 0, { len: 84 }); deco('swing', 58, 0, { len: 66 });
  deco('banner', 40, 12, { len: 15 });
  relief(31, 14, 5, 2, 1); relief(47, 13, 6, 2, 2);
  sec('terrace step', [29, 14], [31, 12], 'base');
  sec('upper step', [44, 12], [46, 11], 'base');
  sec('balcony ledge', [6, 14], [3, 8], 'grapple');

  // ---------------- R02 VINE TERRACE ----------------
  room('R02', 'VINE TERRACE', 2, 1, 3, 1, 'canopy');
  fill(95, 0, 1, 3);
  fill(0, 12, 18, 6); stairR(18, 11, 2); fill(18, 12, 2, 6);
  fill(20, 10, 24, 8);
  stairR(44, 9, 2); fill(44, 10, 2, 8);
  fill(46, 8, 50, 10);
  erase(30, 10, 4, 8);
  erase(66, 8, 4, 10); gate('hatch_r02', 66, 8, 4, 2, 'hatch');
  plat(65, 8, 2); plat(70, 8, 2);            // one-way lips at the top of the hatch shaft
  fill(84, 4, 10, 2); ring(84, 0); vine(88, 0, 4);
  ent('beetle', 26, 9); ent('beetle', 62, 7); ent('snake', 36, 7);
  deco('pillar', 8, 11, { h: 7 }); deco('pillar', 24, 9, { h: 4, broken: 1 }); deco('pillar', 52, 7, { h: 8 });
  deco('pillar', 72, 7, { h: 5, broken: 1 });
  lamp(16, 11); lamp(64, 7); lamp(80, 7);
  deco('swing', 58, 0, { len: 90 }); deco('swing', 70, 0, { len: 74 });
  deco('banner', 34, 9, { len: 17 });
  relief(21, 12, 6, 2, 2); relief(47, 10, 8, 2, 3); relief(60, 10, 6, 2, 1);
  sec('lower stairs', [17, 11], [20, 9], 'base');
  sec('upper stairs', [43, 9], [46, 7], 'base');
  sec('vine platform', [83, 7], [85, 3], 'grapple');
  sec('vine climb', [88, 3], ['R18', 23, 14], 'base');

  // ---------------- R18 WIND LOFT ----------------
  room('R18', 'WIND LOFT', 4, 0, 1, 1, 'canopy');
  fill(31, 0, 1, 18);
  fill(0, 15, 31, 3); erase(24, 15, 3, 3); vine(24, 10, 8);
  fill(0, 11, 8, 7);
  ent('plume', 14, 14); shrine(20, 14);
  deco('pillar', 3, 10, { h: 5 }); deco('pillar', 6, 10, { h: 3, broken: 1 });
  lamp(17, 14); deco('banner', 22, 14, { len: 18 }); deco('swing', 11, 0, { len: 70 });
  relief(1, 12, 6, 2, 3);
  sec('loft terrace', [9, 14], [6, 10], 'double');

  // ---------------- R19 SKY BRIDGE ----------------
  room('R19', 'SKY BRIDGE', 2, 0, 2, 1, 'canopy');
  fill(0, 0, 1, 18); fill(63, 0, 1, 7);
  fill(0, 15, 64, 3); erase(40, 15, 4, 3); gate('hatch_r19', 40, 15, 4, 1, 'hatch');
  fill(58, 11, 6, 7);
  erase(14, 15, 3, 3); erase(27, 15, 3, 3);
  ent('lever', 50, 14, { gate: 'hatch_r19' }); ent('shard', 4, 14); ent('beetle', 56, 14);
  deco('pillar', 10, 14, { h: 5 }); deco('pillar', 22, 14, { h: 7, broken: 1 }); deco('pillar', 34, 14, { h: 6 });
  deco('pillar', 52, 14, { h: 5 });
  deco('banner', 8, 14, { len: 20 }); deco('banner', 47, 14, { len: 20 });
  deco('swing', 20, 0, { len: 82 }); deco('swing', 37, 0, { len: 92 });
  lamp(60, 14);
  sec('bridge walk', [62, 10], [4, 14], 'base');
  sec('bridge gap', [13, 14], [17, 14], 'base');
  sec('sky hatch', [44, 14], ['R02', 42, 9], 'base');

  // ---------------- R03 SUNKEN STAIR ----------------
  room('R03', 'SUNKEN STAIR', 0, 2, 2, 1, 'ruin');
  fill(0, 0, 10, 3); fill(14, 0, 50, 3);
  fill(0, 10, 15, 8);
  stairL(15, 10, 2); fill(15, 11, 2, 7);
  fill(17, 12, 33, 6);
  erase(50, 12, 4, 6); gate('gate_r03', 50, 12, 4, 2, 'hatch');
  fill(54, 12, 10, 6);
  fill(62, 3, 2, 5);
  fill(56, 8, 6, 1);
  ent('lever', 30, 11, { gate: 'gate_r03' }); ent('shard', 59, 7); ent('beetle', 40, 11);
  wall(0, 3, 64, 9, 1); wall(10, 3, 4, 9, 0);
  win(18, 6); win(26, 6); win(36, 6); win(46, 6);
  deco('relief', 21, 10, { kind: 1 }); deco('relief', 41, 10, { kind: 2 });
  lamp(20, 11); lamp(47, 11); deco('pillar', 3, 9, { h: 6 });
  sec('stair down', [14, 9], [17, 11], 'base');
  sec('high ledge', [55, 11], [57, 7], 'double');
  sec('floor gate', [49, 11], ['R06', 51, 12], 'base');

  // ---------------- R04 EAST GALLERIES ----------------
  room('R04', 'EAST GALLERIES', 2, 2, 2, 1, 'ruin');
  fill(0, 0, 30, 3); fill(34, 0, 30, 3);
  fill(0, 12, 18, 6);
  stairR(18, 11, 2); fill(18, 12, 2, 6);
  fill(20, 10, 30, 8);
  erase(50, 10, 4, 8); crm(50, 10, 4);
  fill(54, 10, 10, 8);
  fill(62, 3, 2, 3);
  erase(0, 14, 9, 3); brk(7, 12, 2, 2);
  ent('shard', 2, 16); ent('beetle', 40, 9); ent('snake', 36, 7);
  wall(0, 3, 64, 9, 1);
  win(8, 5); win(14, 5); win(26, 5); win(40, 5); win(46, 5); win(58, 5);
  deco('relief', 23, 8, { kind: 3 }); deco('relief', 43, 8, { kind: 1 });
  lamp(12, 11); lamp(36, 9); lamp(58, 9); deco('pillar', 4, 11, { h: 6 });
  sec('gallery stairs', [17, 11], [20, 9], 'base');
  sec('crumbling bridge', [49, 9], [54, 9], 'base');
  sec('hidden cellar', [6, 11], [7, 16], 'base', { brk: 1 });

  // ---------------- R05 BELL COURT ----------------
  room('R05', 'BELL COURT', 5, 1, 1, 2, 'court');
  fill(0, 0, 1, 3); fill(0, 8, 1, 16); fill(0, 28, 1, 8);
  fill(28, 0, 4, 36);
  fill(0, 33, 28, 3);
  fill(0, 8, 11, 3);
  fill(0, 28, 10, 5);
  plat(13, 10, 6);
  fill(22, 3, 6, 1); ring(22, 3); fill(22, 7, 6, 3);
  vine(11, 8, 25);
  water(12, 28, 30 * TS, 3 * TS);
  waterfall(27, 0, 30 * TS);
  ent('shard', 25, 6);
  deco('pillar', 3, 7, { h: 5 }); deco('pillar', 8, 7, { h: 4, broken: 1 }); deco('pillar', 4, 27, { h: 4 });
  deco('bell', 15, 0, { len: 46 }); deco('swing', 24, 0, { len: 104 });
  lamp(6, 27); lamp(2, 7);
  sec('court vine', [11, 32], [9, 7], 'base');
  sec('lower door', [9, 27], [0, 27], 'base');
  sec('bell ledge', [18, 9], [23, 6], 'grapple');

  // ---------------- R06 ROOT TUNNELS ----------------
  room('R06', 'ROOT TUNNELS', 0, 3, 2, 1, 'tunnel');
  fill(0, 0, 50, 3); fill(54, 0, 10, 3);
  fill(0, 13, 64, 5); erase(44, 13, 4, 5);
  fill(0, 3, 5, 6); brk(4, 9, 1, 4);
  fill(62, 3, 2, 6);
  fill(20, 11, 8, 2);
  ent('shard', 1, 12); ent('bat', 14, 3); ent('bat', 34, 3); ent('bat', 48, 3);
  deco('root', 8, 3, { len: 30 }); deco('root', 17, 3, { len: 44 }); deco('root', 30, 3, { len: 26 });
  deco('root', 38, 3, { len: 40 }); deco('root', 57, 3, { len: 30 });
  deco('mush', 12, 12); deco('mush', 33, 12); deco('mush', 56, 12);
  sec('root hump', [19, 12], [21, 10], 'base');
  sec('hidden alcove', [5, 12], [2, 12], 'base', { brk: 1 });
  sec('pit drop', [43, 12], ['R08', 45, 14], 'base');

  // ---------------- R07 ROOT CHASM ----------------
  room('R07', 'ROOT CHASM', 2, 3, 2, 1, 'tunnel');
  fill(0, 0, 18, 3); fill(22, 0, 18, 3); fill(44, 0, 20, 3);
  fill(0, 13, 26, 5);
  erase(26, 3, 9, 15); fill(26, 17, 9, 1); spike(26, 16, 9);
  fill(35, 13, 29, 5); erase(40, 13, 4, 5);
  root(28, 7); root(32, 7);
  fill(0, 3, 1, 6); fill(62, 3, 2, 6);
  ent('bat', 30, 3); ent('bat', 48, 3);
  deco('root', 6, 3, { len: 34 }); deco('root', 14, 3, { len: 28 }); deco('root', 38, 3, { len: 40 });
  deco('root', 52, 3, { len: 36 }); deco('root', 58, 3, { len: 24 });
  deco('mush', 10, 12); deco('mush', 55, 12);
  sec('root chasm', [25, 12], [35, 12], 'grapple');
  sec('east door', [61, 12], ['R10', 1, 30], 'base');

  // ---------------- R08 FLOODED HALL ----------------
  room('R08', 'FLOODED HALL', 1, 4, 2, 1, 'flooded');
  fill(0, 0, 12, 3); fill(16, 0, 48, 3);
  erase(0, 3, 9, 15); fill(0, 17, 9, 1); spike(0, 16, 9);
  fill(9, 15, 55, 3);
  fill(62, 3, 2, 8); gate('gate_r08', 62, 11, 2, 4, 'portcullis');
  water(10, 62, 15 * TS - 9, 9);
  fill(16, 13, 4, 2); fill(23, 11, 5, 4); fill(31, 12, 5, 3);
  ring(6, 8); ring(2, 8);
  ent('lever', 33, 11, { gate: 'gate_r08' }); ent('beetle', 25, 10); ent('snake', 50, 12);
  wall(9, 3, 55, 12, 3);
  for (const px of [13, 21, 29, 40, 48, 56]) deco('pillar', px, 14, { h: 11, wet: 1 });
  win(18, 5); win(36, 5); win(44, 5); win(54, 5);
  deco('relief', 26, 9, { kind: 2 }); deco('relief', 50, 9, { kind: 3 });
  lamp(18, 12); lamp(34, 11); lamp(58, 14);
  sec('flooded chasm', [9, 14], ['R17', 30, 14], 'grapple');
  sec('platform hops', [15, 14], [17, 12], 'base');
  sec('hall gate', [60, 14], ['R09', 1, 14], 'base');

  // ---------------- R17 WEST VAULT ----------------
  room('R17', 'WEST VAULT', 0, 4, 1, 1, 'vault');
  fill(0, 0, 32, 3); fill(0, 15, 32, 3);
  fill(31, 3, 1, 8);
  erase(14, 15, 4, 3); brk(14, 15, 4, 2);
  ent('statue', 8, 14); ent('shard', 3, 14);
  wall(0, 3, 31, 12, 4);
  lamp(6, 14); lamp(22, 14);
  deco('relief', 12, 9, { kind: 1 }); deco('relief', 20, 9, { kind: 2 });
  sec('vault walk', [30, 14], [3, 14], 'base');
  sec('breakable floor', [13, 14], ['R20', 15, 14], 'base', { brk: 1 });

  // ---------------- R20 ROOT CELLAR ----------------
  room('R20', 'ROOT CELLAR', 0, 5, 1, 1, 'tunnel');
  fill(0, 0, 14, 3); fill(18, 0, 14, 3);
  fill(0, 15, 32, 3);
  ent('bat', 22, 3); ent('bat', 8, 3);
  deco('root', 4, 3, { len: 36 }); deco('root', 26, 3, { len: 30 }); deco('mush', 10, 14); deco('mush', 27, 14);
  sec('cellar walk', [15, 14], [4, 14], 'base');

  // ---------------- R09 DROWNED COLONNADE ----------------
  room('R09', 'DROWNED COLONNADE', 3, 4, 2, 1, 'flooded');
  fill(0, 0, 8, 3); fill(12, 0, 34, 3); fill(46, 0, 18, 3);
  fill(0, 15, 64, 3); erase(20, 15, 4, 3);
  fill(0, 3, 1, 8); fill(63, 3, 1, 12);
  water(1, 63, 15 * TS - 9, 9);
  fill(3, 13, 3, 2); fill(9, 12, 3, 3); fill(16, 13, 3, 2); fill(23, 12, 4, 3); fill(31, 12, 4, 3);
  fill(44, 12, 4, 3); fill(54, 13, 4, 2);
  fill(37, 8, 7, 2);
  ent('shard', 40, 7); ent('snake', 28, 12); ent('beetle', 24, 11);
  wall(1, 3, 62, 12, 3);
  win(6, 5); win(18, 5); win(30, 5); win(50, 5); win(60, 5);
  deco('relief', 9, 9, { kind: 3 }); deco('relief', 51, 9, { kind: 1 });
  lamp(14, 10); lamp(45, 11); lamp(58, 14);
  sec('colonnade walk', [1, 14], [19, 14], 'base');
  sec('drain hole', [19, 14], ['R11', 19, 13], 'base', { noForce: 1 });
  sec('colonnade top', [33, 11], [38, 7], 'double');

  // ---------------- R10 CISTERN SHAFT ----------------
  room('R10', 'CISTERN SHAFT', 4, 2, 1, 2, 'flooded');
  fill(0, 0, 1, 6); fill(0, 10, 1, 17); fill(0, 31, 1, 5);
  fill(31, 0, 1, 6); fill(31, 10, 1, 26);
  fill(1, 0, 1, 6); fill(6, 0, 1, 6);
  fill(0, 10, 12, 2);
  fill(6, 8, 4, 2);
  fill(19, 10, 13, 2);
  plat(13, 10, 5);
  vine(12, 10, 21);
  plat(0, 31, 12);
  fill(9, 33, 3, 1); fill(6, 32, 3, 2);
  fill(0, 34, 32, 2); erase(14, 34, 4, 2);
  water(1, 14, 34 * TS - 9, 9); water(18, 31, 34 * TS - 9, 9);
  plat(2, 6, 4); ent('lever', 5, 4, { gate: 'hatch_r02' });
  wall(0, 0, 32, 34, 3);
  win(10, 4); win(20, 4); win(26, 4); win(22, 14); win(12, 14); win(26, 22);
  lamp(3, 9); lamp(28, 9); lamp(3, 30); lamp(26, 33);
  sec('cistern bridge', [11, 9], [13, 9], 'base');
  sec('hatch chimney', [5, 5], ['R02', 65, 7], 'walljump');
  sec('cistern steps', [12, 33], [7, 31], 'base');
  sec('shaft vine', [11, 30], [11, 9], 'base');
  sec('drain', [13, 33], ['R09', 48, 14], 'base');

  // ---------------- R11 CRYSTAL APPROACH ----------------
  room('R11', 'CRYSTAL APPROACH', 3, 5, 1, 1, 'crystal');
  fill(0, 0, 20, 3); fill(24, 0, 8, 3);
  fill(0, 14, 32, 4); erase(20, 14, 4, 4); gate('hatch_r11', 20, 14, 4, 4, 'hatch');
  plat(19, 14, 2); plat(24, 14, 2);          // one-way lips at the top of the hatch shaft
  fill(0, 3, 3, 6); brk(2, 9, 1, 5);
  fill(8, 12, 3, 2);
  fill(31, 3, 1, 7);
  shrine(14, 13); ent('bat', 10, 3); ent('bat', 27, 3);
  wall(0, 3, 32, 11, 5);
  for (const [cx, cy, s] of [[6, 13, 2], [12, 13, 1], [18, 13, 2], [26, 13, 1], [29, 13, 2], [5, 3, 1], [16, 3, 2]]) {
    deco('crystal', cx, cy, { s, up: cy < 5 ? 1 : 0 }); light(cx, cy - 0.4, 22 + s * 6, 1, { src: 'crystal' });
  }
  sec('crystal alcove', [3, 13], [1, 13], 'base', { brk: 1 });

  // ---------------- R12 GEODE HOLLOW (mini-boss) ----------------
  room('R12', 'GEODE HOLLOW', 4, 5, 2, 1, 'crystal');
  fill(0, 0, 64, 3); fill(0, 14, 64, 4);
  fill(0, 3, 2, 7); fill(62, 3, 2, 7);
  gate('boss_door', 62, 10, 2, 4, 'crystal');
  plat(14, 11, 5); plat(45, 11, 5);
  ent('boss', 32, 13);
  wall(0, 3, 64, 11, 5);
  for (const [cx, cy, s] of [[6, 13, 3], [12, 13, 2], [22, 13, 3], [38, 13, 3], [50, 13, 2], [58, 13, 3], [10, 3, 2], [20, 3, 3], [36, 3, 2], [52, 3, 3]]) {
    deco('crystal', cx, cy, { s, up: cy < 5 ? 1 : 0 }); light(cx, cy - 0.4, 22 + s * 6, 1, { src: 'crystal' });
  }
  sec('arena walk', [1, 13], [31, 13], 'base');
  sec('boss door', [60, 13], ['R13', 1, 31], 'base');

  // ---------------- R13 THE DESCENT ----------------
  room('R13', 'THE DESCENT', 6, 4, 1, 2, 'tunnel');
  fill(0, 0, 32, 2);
  fill(0, 2, 1, 26); fill(0, 32, 1, 4);
  fill(31, 0, 1, 36);
  fill(0, 32, 32, 4); erase(22, 32, 4, 4);
  fill(9, 14, 12, 14); erase(13, 14, 4, 14);
  plat(12, 14, 2); plat(17, 14, 2);          // one-way lips: climb out of the chimney through them
  plat(12, 30, 6);
  ent('bat', 5, 2); ent('bat', 25, 2); ent('bat', 19, 28);
  waterfall(29, 2, 32 * TS - 9); water(25, 31, 32 * TS - 9, 9);
  deco('root', 4, 2, { len: 40 }); deco('root', 22, 2, { len: 30 }); deco('root', 26, 18, { len: 34 });
  deco('root', 5, 18, { len: 30 });
  lamp(3, 31); lamp(24, 31); deco('mush', 8, 31);
  sec('chimney climb', [13, 29], [11, 13], 'walljump');
  sec('descent hole', [21, 31], ['R16', 55, 14], 'base');

  // ---------------- R16 TEMPLE NAVE ----------------
  room('R16', 'TEMPLE NAVE', 5, 6, 2, 1, 'temple');
  fill(0, 0, 54, 3); fill(58, 0, 6, 3);
  fill(0, 3, 1, 7); fill(63, 3, 1, 12);
  fill(0, 15, 64, 3);
  water(1, 63, 15 * TS - 9, 9);
  fill(8, 14, 3, 1); fill(30, 14, 3, 1);
  ent('statue', 20, 14); ent('statue', 44, 14);
  wall(0, 3, 63, 12, 6);
  for (const px of [5, 13, 25, 33, 37, 49, 57]) deco('pillar', px, 14, { h: 12, wet: 1, temple: 1 });
  for (const bx of [6, 16, 28, 40, 50, 60]) brazier(bx, 14);
  deco('relief', 10, 9, { kind: 2 }); deco('relief', 34, 9, { kind: 3 }); deco('relief', 46, 9, { kind: 2 });
  deco('banner', 22, 3, { len: 24 }); deco('banner', 42, 3, { len: 24 });
  sec('nave walk', [55, 14], [2, 14], 'base');

  // ---------------- R14 ANTECHAMBER ----------------
  room('R14', 'ANTECHAMBER', 3, 6, 2, 1, 'temple');
  fill(0, 0, 20, 3); fill(24, 0, 40, 3);
  fill(0, 15, 64, 3);
  fill(0, 8, 46, 2);
  fill(62, 3, 2, 7);
  water(1, 62, 15 * TS - 9, 9);
  ent('statue', 14, 14); ent('statue', 30, 14); shrine(52, 14);
  ent('lever', 40, 7, { gate: 'hatch_r11' });
  wall(0, 3, 62, 12, 6);
  for (const px of [6, 22, 38, 46, 58]) deco('pillar', px, 14, { h: 12, wet: 1, temple: 1 });
  for (const bx of [9, 19, 33, 43, 55]) brazier(bx, 14);
  deco('relief', 26, 11, { kind: 1 }); deco('relief', 50, 11, { kind: 3 });
  deco('banner', 12, 3, { len: 24 }); deco('banner', 34, 3, { len: 24 });
  sec('antechamber walk', [61, 14], [2, 14], 'base');
  sec('gallery', ['R15', 61, 7], [4, 7], 'base');
  sec('hatch climb', [21, 7], ['R11', 19, 13], 'double');

  // ---------------- R15 RELIC SANCTUM ----------------
  room('R15', 'RELIC SANCTUM', 1, 6, 2, 1, 'temple');
  fill(0, 0, 64, 3); fill(0, 15, 64, 3);
  fill(0, 3, 1, 12);
  fill(50, 8, 14, 2); ring(50, 4);
  fill(10, 13, 5, 2);
  gate('relic_door', 62, 10, 2, 5, 'portcullis', true);
  water(1, 62, 15 * TS - 9, 9);
  ent('relic', 12, 12);
  wall(0, 3, 64, 12, 6);
  for (const px of [6, 22, 34, 42, 56]) deco('pillar', px, 14, { h: 12, wet: 1, temple: 1 });
  for (const bx of [3, 8, 18, 26, 38, 46, 58]) brazier(bx, 14);
  deco('relief', 28, 9, { kind: 2 }); deco('relief', 40, 9, { kind: 1 });
  deco('banner', 16, 3, { len: 24 }); deco('banner', 30, 3, { len: 24 }); deco('banner', 44, 3, { len: 24 });
  sec('relic dais', [9, 14], [11, 12], 'base');
  sec('sanctum exit', [48, 14], [51, 7], 'grapple');

  for (const s of sections) {
    cur = s.roomA;
    const A = resolve(s.a), B = resolve(s.b);
    s.ax = A[0]; s.ay = A[1]; s.bx = B[0]; s.by = B[1];
    s.x = (A[0] + B[0] + 1) * TS / 2; s.y = (A[1] + B[1] + 1) * TS / 2;
    delete s.a; delete s.b;
  }
  for (let i = 0; i < vines.length; i++) for (let j = vines.length - 1; j > i; j--) {
    const a = vines[i], b = vines[j];
    if (a.x === b.x && (a.y1 === b.y0 || b.y1 === a.y0)) { a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1); vines.splice(j, 1); }
  }
  // attach gate indices to their levers and index entities by room
  for (const s of spawns) if (s.type === 'lever') { s.gateIdx = gates.findIndex(g => g.id === s.gate); }
  for (const r of rooms) {
    r.spawns = spawns.filter(s => s.room === r.idx);
    r.decos = decos.filter(d => d.room === r.idx);
    r.lights = lights.filter(l => l.room === r.idx);
    r.waters = waters.filter(w => w.room === r.idx);
  }
  const music = { canopy: 'canopy', court: 'ruin', ruin: 'ruin', tunnel: 'tunnel', flooded: 'flooded', crystal: 'crystal', temple: 'temple', vault: 'ruin' };
  for (const r of rooms) r.music = music[r.biome] || 'canopy';
}
buildWorld();
