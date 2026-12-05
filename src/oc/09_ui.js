// ============================================================================
// UI — health pips, boss bar, messages, the how-to card, the persistent control
// strip, the map, Bayer-dither transitions, and the attract-mode autopilot.
// ============================================================================
const STRIP_KEYS = [['A/D', 'MOVE'], ['SPACE', 'JUMP'], ['J', 'STRIKE'], ['K', 'GRAPPLE'], ['M', 'MAP'], ['N', 'SOUND']];
const HOWTO = [
  'GOAL: FIND THE RELIC IN THE SUNKEN TEMPLE',
  'A D / ARROWS  MOVE     SPACE / W  JUMP',
  'HOLD JUMP TO RISE HIGHER   JUMP AT WALLS',
  'J  STRIKE     K  GRAPPLE ONCE FOUND',
  'M / TAB  MAP    N  SOUND    P  PAUSE',
  'AIM WITH THE ARROW KEYS, W / S REEL',
];
const MAPCOL = { canopy: C.JUNG2, court: C.JUNG2, ruin: C.STONE2, tunnel: C.BARK1, flooded: C.STEEL, crystal: C.CRYS0, temple: C.JUNG1, vault: C.STONE1 };

function drawPanel(x, y, w, h) {
  drect(x, y, w, h, C.INK, 13);
  rect(x, y, w, 1, C.STONE4); rect(x, y + h - 1, w, 1, C.STONE1); rect(x, y, 1, h, C.STONE3); rect(x + w - 1, y, 1, h, C.STONE1);
  rect(x + 2, y + 2, w - 4, 1, C.STONE1); rect(x + 2, y + h - 3, w - 4, 1, C.STONE0);
  for (const [cx, cy] of [[x + 3, y + 3], [x + w - 5, y + 3], [x + 3, y + h - 5], [x + w - 5, y + h - 5]]) { px(cx, cy, C.STONE5); px(cx + 1, cy, C.STONE3); px(cx, cy + 1, C.STONE3); px(cx + 1, cy + 1, C.STONE1); }
}
function drawHud() {
  const p = game.player;
  for (let i = 0; i < p.maxHp; i++) {
    const x = 6 + i * 7, y = 6, on = i < p.hp;
    px(x + 1, y, on ? C.PINKL : C.STONE1); px(x + 2, y, on ? C.PINKL : C.STONE1); px(x, y + 1, on ? C.PINK : C.STONE1); px(x + 3, y + 1, on ? C.PINK : C.STONE1);
    px(x, y + 2, on ? C.PINK : C.STONE1); px(x + 3, y + 2, on ? C.PINK : C.STONE1); px(x + 1, y + 3, on ? C.PINK : C.STONE1); px(x + 2, y + 3, on ? C.PINK : C.STONE1); px(x + 1, y + 4, on ? C.RED : C.STONE0); px(x + 2, y + 4, on ? C.RED : C.STONE0);
    if (on) px(x + 1, y + 1, C.WHITE);
  }
  let ix = 8 + p.maxHp * 7 + 4;
  if (p.grapple) { rect(ix, 8, 4, 4, C.TEAL0); px(ix + 1, 8, C.TEAL1); px(ix + 1, 9, C.WHITE); px(ix + 2, 10, C.TEAL1); ix += 7; }
  if (p.dbl) { rect(ix, 8, 4, 4, C.SKY); px(ix + 1, 8, C.WHITE); px(ix + 2, 9, C.MIST); }
  if (game.bossBar > 0) {
    const w = 140, x = (W - w) >> 1, y = 8;
    rect(x - 2, y - 2, w + 4, 8, C.INK); rect(x - 1, y - 1, w + 2, 6, C.STONE1);
    const b = game.boss.find(q => q.room === game.room);
    if (b) { const f = Math.round(w * b.hp / b.maxHp); rect(x, y, f, 4, C.CRYS1); rect(x, y, f, 1, C.CRYS2); if (b.rage) rect(x, y + 3, f, 1, C.RED); }
  }
  if (game.msg && game.msg.t > 0) {
    const m = game.msg; m.t--;
    if (m.t > 0) {
      const w = textW(m.text) + 14, x = (W - w) >> 1;
      drect(x, 24, w, 11, C.INK, m.t < 20 ? m.t * 0.8 : 13);
      rect(x, 24, w, 1, C.STONE4); rect(x, 34, w, 1, C.STONE1);
      textC(m.text, W / 2, 27, m.t < 20 && (m.t & 1) ? C.STONE3 : C.STONE6);
    }
  }
}
function drawStrip() {
  rect(0, H - 9, W, 9, C.INK); rect(0, H - 9, W, 1, C.STONE1);
  let s = '';
  const segs = [];
  for (const [k, label] of STRIP_KEYS) { segs.push([k, 1], [label, 0], ['  ', 0]); }
  let tw = 0; for (const [txt] of segs) tw += textW(txt) + (txt === '  ' ? 0 : 0);
  let x = (W - tw) >> 1;
  for (const [txt, isKey] of segs) {
    if (txt === '  ') { x += 6; continue; }
    const dim = txt === 'GRAPPLE' && !game.player.grapple;
    text(txt, x, H - 7, isKey ? (dim ? C.STONE2 : C.YELLOW) : dim ? C.STONE1 : C.STONE4);
    x += textW(txt) + 5;
  }
}
function drawHowto() {
  const w = 300, h = 84, x = (W - w) >> 1, y = 58;
  drawPanel(x, y, w, h);
  for (let i = 0; i < HOWTO.length; i++) textC(HOWTO[i], W / 2, y + 9 + i * 11, i === 0 ? C.YELLOW : i === 5 ? C.STONE4 : C.STONE6);
  textC(game.paused ? 'PAUSED' : 'PRESS ANY KEY', W / 2, y + h - 10, C.TEAL1);
}
function drawMap() {
  drect(0, 0, W, H - 9, C.INK, 12);
  const mx = 152, my = 74, cw = 22, chh = 13;
  drawPanel(mx - 12, my - 22, 8 * cw + 24, 7 * chh + 46);
  textC('MAP', W / 2, my - 16, C.STONE5);
  for (const r of rooms) {
    if (!game.explored[r.idx]) continue;
    const x = mx + r.gx * cw, y = my + r.gy * chh, w = r.gw / CW * cw, h = r.gh / CH * chh;      // room size in screens
    rect(x + 1, y + 1, w - 1, h - 1, MAPCOL[r.biome] || C.STONE2);
    rect(x + 1, y + 1, w - 1, 1, C.STONE4);
    if (r.idx === game.room && (game.frame & 16)) { rect(x, y, w + 1, 1, C.WHITE); rect(x, y + h, w + 1, 1, C.WHITE); rect(x, y, 1, h + 1, C.WHITE); rect(x + w, y, 1, h + 1, C.WHITE); }
  }
  for (const e of game.ents) {
    if (!game.explored[e.room] || e.taken) continue;
    const r = rooms[e.room], x = mx + (e.x / W) * cw, y = my + (e.y / H) * chh;
    if (e.type === 'shrine') { rect(x - 1, y - 1, 3, 3, e.lit ? C.TEAL1 : C.TEAL0); if (e.lit) px(x, y, C.WHITE); }
    else if (e.type === 'relic' || e.type === 'plume') { rect(x - 1, y - 1, 3, 3, C.YELLOW); px(x, y, C.WHITE); }
  }
  for (const s of spawns) if (s.type === 'shard' && game.explored[s.room] && !game.taken['shard' + s.x + '_' + s.y]) { const x = mx + (s.x / W) * cw, y = my + (s.y / H) * chh; px(x, y, C.PINK); px(x + 1, y, C.PINKL); px(x, y + 1, C.PINKL); }
  if (game.frame & 8) { const p = game.player, x = mx + (p.x / W) * cw, y = my + (p.y / H) * chh; rect(x - 1, y - 1, 3, 3, C.WHITE); }
  const ly = my + 7 * chh + 8;
  rect(mx + 4, ly, 3, 3, C.TEAL1); text('SHRINE', mx + 11, ly - 1, C.STONE4);
  px(mx + 58, ly + 1, C.PINK); px(mx + 59, ly + 1, C.PINKL); text('SHARD', mx + 64, ly - 1, C.STONE4);
  rect(mx + 104, ly, 3, 3, C.YELLOW); text('RELIC', mx + 111, ly - 1, C.STONE4);
  rect(mx + 150, ly, 3, 3, C.WHITE); text('YOU', mx + 157, ly - 1, C.STONE4);
}
function drawWipe() {
  const w = game.wipe;
  if (!w) return;
  const half = w.dur / 2, lv = Math.round((w.t < half ? w.t / half : 1 - (w.t - half) / half) * 16);
  if (lv > 0) drect(0, 0, W, H - 9, w.kind === 'light' ? C.WHITE : C.INK, lv);
}
function drawUi() {
  if (game.mode === 'play') {
    drawHud();
    if (game.mapOpen) drawMap();
    if (game.howto > 0 || game.paused) drawHowto();
  } else {
    if ((game.frame % 90) < 60) textC('PRESS ANY KEY TO PLAY', W / 2, H - 21, C.STONE5, C.INK);
  }
  if (game.soundHint > 0) {
    const a = Math.min(1, game.soundHint / 60);
    if (a > 0.5 || (game.frame & 1)) textC('CLICK OR PRESS A KEY FOR SOUND', W / 2, H - 32, C.STONE4, C.INK);
  }
  drawStrip();
  drawWipe();
}

// ---- attract mode: a small autopilot walks a scripted route ---------------------------
function demoRoute() {
  const Wp = (room, x, y, f) => { const r = rooms.find(q => q.id === room); return Object.assign({ x: (r.gx * CW + x) * TS + 7, y: (r.gy * CH + y) * TS + 15 }, f || {}); };
  return [
    Wp('R01', 18, 14), Wp('R01', 29, 14), Wp('R01', 31, 12), Wp('R01', 36, 12, { strike: 1 }), Wp('R01', 37, 12, { strike: 1 }), Wp('R01', 44, 12), Wp('R01', 46, 11),
    Wp('R02', 3, 11), Wp('R02', 12, 11), Wp('R02', 16, 11, { strike: 1 }), Wp('R02', 17, 11), Wp('R02', 20, 9), Wp('R02', 24, 9, { strike: 1 }), Wp('R02', 25, 9, { strike: 1 }),
    Wp('R02', 27, 9, { wait: 50 }), Wp('R02', 43, 9), Wp('R02', 46, 7), Wp('R02', 52, 7), Wp('R02', 56, 7, { wait: 40 }),
    Wp('R02', 46, 7), Wp('R02', 43, 9), Wp('R02', 20, 9), Wp('R02', 17, 11), Wp('R02', 3, 11), Wp('R01', 46, 11), Wp('R01', 44, 12), Wp('R01', 31, 12), Wp('R01', 29, 14), Wp('R01', 20, 14),
  ];
}
let DEMO = null;
function autopilot(p) {
  if (!DEMO) DEMO = demoRoute();
  const inp = { left: false, right: false, up: false, down: false, jump: false, strike: false, grapple: false };
  const wp = DEMO[game.demoI];
  const edge = () => {                                  // pressed-this-frame edges, like the real input
    const pv = game.demoPrev || {};
    inp.pj = inp.jump && !pv.jump; inp.ps = inp.strike && !pv.strike; inp.pg = inp.grapple && !pv.grapple;
    inp.pu = inp.up && !pv.up; inp.pd = inp.down && !pv.down; inp.pl = inp.left && !pv.left; inp.pr = inp.right && !pv.right;
    game.demoPrev = { jump: inp.jump, strike: inp.strike, grapple: inp.grapple, up: inp.up, down: inp.down, left: inp.left, right: inp.right };
    return inp;
  };
  if (!wp) return edge();
  const dx = wp.x - p.x, dy = wp.y - p.y, dir = dx > 0 ? 1 : -1;
  if (p.onGround) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 9) {
      if (wp.strike) inp.strike = true;
      if (wp.wait && game.demoWait < wp.wait) { game.demoWait++; return edge(); }
      game.demoWait = 0; game.demoI++;
      return edge();
    }
    if (Math.abs(dx) > 1.5) { if (dir > 0) inp.right = true; else inp.left = true; }
    if (dy < -4) { if (p.hitWall || Math.abs(dx) < 20) inp.jump = true; }
    else if (Math.abs(dx) > 8 && !groundAt(p.x + dir * 5, p.y, 2, 2, false)) inp.jump = true;
  } else {
    if (Math.abs(dx) > 1.5) { if (dir > 0) inp.right = true; else inp.left = true; }
    if (p.vy < 0) inp.jump = true;                         // full-height jumps
  }
  return edge();
}
