// ============================================================================
// ENTITIES — beetles (IK legs), bats, vine snakes (verlet bodies), stone
// guardian statues that wake, the Geode Warden mini-boss, projectiles, relic
// shards, the relic and the plume, save shrines, levers and gates, breakable
// walls, crumbling floors, swinging vines, banners, the bell and waterfalls.
// ============================================================================
function touchPlayer(e) {
  const p = game.player;
  return p.state !== 'dead' && Math.abs(p.x - e.x) < (p.w + e.w) / 2 && p.y > e.y - e.h && p.y - p.h < e.y;
}
function hitEntity(e, dmg, dir) {
  if (e.dead) return false;
  e.hp -= dmg; e.flash = FX.FLASH_FRAMES;
  const heavy = e.type === 'statue' || e.type === 'boss';
  e.kbDir = dir; e.kbT = 0; e.kbScale = heavy ? 0.3 : 1;
  const cy = e.y - e.h / 2;
  burst(PT.DEBRIS, 8, e.x, cy, 1.9, 22, e.type === 'beetle' ? [C.TEAL1, C.TEAL0, C.WHITE] : e.type === 'bat' ? [C.CRYS1, C.CRYS0, C.WHITE] : e.type === 'snake' ? [C.JUNG4, C.JUNG3, C.YELLOW] : [C.STONE4, C.STONE3, C.WHITE]);
  burst(PT.SPARK, 4, e.x, cy, 1.4, 16, [C.WHITE, C.YELLOW]);
  flashLight(e.x, cy, 24, 0, 5);
  if (e.hp <= 0) {
    game.freeze = FX.KILL_FREEZE;
    addShake(heavy ? FX.BIG_SHAKE_PX : FX.SHAKE_PX + 1, heavy ? FX.BIG_SHAKE_FRAMES : FX.SHAKE_FRAMES + 2);
    sfx('kill');
    if (e.type === 'beetle') { e.dead = true; burst(PT.DEBRIS, 10, e.x, cy, 2.2, 30, [C.TEAL1, C.TEAL0, C.JUNG3]); }
    else if (e.type === 'bat') { e.dead = true; burst(PT.DEBRIS, 8, e.x, cy, 2.0, 26, [C.CRYS1, C.CRYS0]); }
    else if (e.type === 'snake') { e.dead = true; burst(PT.DEBRIS, 10, e.x, cy, 2.0, 28, [C.JUNG4, C.JUNG3, C.YELLOW]); }
    else if (e.type === 'statue') {
      e.dead = true; sfx('break');
      burst(PT.DEBRIS, 30, e.x, cy, 3.0, 60, [C.STONE4, C.STONE3, C.STONE2, C.STONE1]);
      for (let i = 0; i < 6; i++) addPart(PT.SMOKE, e.x + (vrng() - 0.5) * 12, e.y - 4, (vrng() - 0.5) * 0.3, -0.4, 40, C.STONE3);
    }
  } else { game.freeze = FX.HIT_FREEZE; addShake(FX.SHAKE_PX, FX.SHAKE_FRAMES); sfx('hit'); }
  return true;
}

// ---- beetle ---------------------------------------------------------------------
function makeBeetle(s) {
  return {
    type: 'beetle', x: s.x, y: s.y, w: 12, h: 8, vx: 0, vy: 0, onGround: true, dir: hash2(s.x, s.y, 3) < 0.5 ? 1 : -1,
    hp: ENEMY.BEETLE_HP, flash: 0, kbT: -1, kbDir: 1, kbScale: 1, state: 'patrol', t: 0, cd: 0, room: s.room, step: 0,
    legs: [0, 1, 2].map(i => ({ fx: s.x + (i - 1) * 5, fy: s.y, lift: 0, tx: 0 })),
  };
}
function updateBeetle(e) {
  const pl = game.player;
  if (e.kbT >= 0) { e.vx = e.kbDir * kbVel(e.kbT) * e.kbScale; if (++e.kbT >= FX.KNOCKBACK_FRAMES) e.kbT = -1; }
  else {
    const dx = pl.x - e.x, dy = pl.y - e.y;
    e.t++; if (e.cd > 0) e.cd--;
    const edge = !groundAt(e.x + e.dir * 8, e.y, 2, 2, false);
    if (e.state === 'patrol') {
      e.vx = e.dir * ENEMY.BEETLE_SPEED;
      if (e.hitWall || edge) { e.dir = -e.dir; e.vx = e.dir * ENEMY.BEETLE_SPEED; }
      if (Math.abs(dx) < 46 && Math.abs(dy) < 14 && Math.sign(dx) === e.dir && e.cd === 0 && pl.state !== 'dead') { e.state = 'charge'; e.t = 0; sfx('beetle'); }
    } else {
      e.vx = e.dir * ENEMY.BEETLE_CHARGE;
      if (e.hitWall || edge) { e.dir = -e.dir; e.state = 'patrol'; e.cd = 50; }
      else if (e.t > 50) { e.state = 'patrol'; e.cd = 70; }
    }
  }
  e.vy += MOVE.GRAVITY; if (e.vy > MOVE.MAX_FALL) e.vy = MOVE.MAX_FALL;
  moveBox(e, e.vx, e.vy);
  e.onGround = groundAt(e.x, e.y, e.w, e.h, false);
  if (e.onGround) e.vy = 0;
  for (let i = 0; i < 3; i++) {                         // IK legs plant on the ground, tripodal gait
    const l = e.legs[i], home = e.x + (i - 1) * 5 + e.dir * 2;
    if (l.lift > 0) { l.lift--; l.fx += (l.tx - l.fx) * 0.5; l.fy = e.y - Math.sin((1 - l.lift / 4) * Math.PI) * 2; }
    else {
      l.fy = e.y;
      if (Math.abs(l.fx - home) > 3.5 && ((i + e.step) & 1) === 0) { l.tx = home + e.vx * 3; l.lift = 4; e.step++; }
      else if (Math.abs(l.fx - home) > 6) l.fx = home;
    }
  }
  if (touchPlayer(e)) hurtPlayer(pl, 1, e.x);
}
const BEETLE_ROWS = ['....tttt.....', '...tTTTTt....', '..tTTwwTTt...', '.tTTTwwTTTt..', '.tTTTTTTTTtk.', '.tTTTTTTTTkk.', '..tTTTTTTtk..', '...tttttt....'];
function drawBeetle(e, cam) {
  const x = Math.round(e.x) - Math.round(cam.x), y = Math.round(e.y) - Math.round(cam.y);
  for (let i = 0; i < 3; i++) {
    const l = e.legs[i], hx = x + (i - 1) * 4, hy = y - 3;
    const k = ik2(hx, hy, l.fx - Math.round(cam.x), l.fy - Math.round(cam.y), 3.4, 3.4, i === 0 ? 1 : i === 2 ? -1 : 1);
    line(hx, hy, k[0], k[1], C.INK); line(k[0], k[1], k[2], k[3], C.INK);
  }
  const f = e.dir < 0, w = e.flash > 0;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 13; i++) {
    const ch = BEETLE_ROWS[j][i];
    if (ch === '.') continue;
    px(x + (f ? 12 - i : i) - 6, y - 8 + j, w ? C.FLASH : ch === 't' ? C.TEAL0 : ch === 'T' ? C.TEAL1 : ch === 'w' ? C.WHITE : C.INK);
  }
  if (!w) { px(x + (f ? -7 : 7), y - 6, C.YELLOW); px(x + (f ? -8 : 8), y - 9, C.INK); px(x + (f ? -9 : 9), y - 10, C.INK); }
}

// ---- bat ------------------------------------------------------------------------
const BAT_ROOST = ['..k..k..', '..vkv..', '..vvv..', '..vVv..', '..vVv..', '...v...'];
const BAT_FLY = [
  ['k.......k', 'kk.....kk', 'kvk...kvk', '.vvk.kvv.', '..vvvvv..', '...vVv...', '...vvv...', '....k....'],
  ['..........', 'kk.....kk.', 'kvkk.kkv..', '.vvvvvvv..', '..vvVvv...', '...vvv....', '....k.....', '..........'],
  ['....k....', '...vvv...', '..vvVvv..', '.vvvvvvv.', 'kvkk.kkvk', 'kk.....kk', 'k.......k', '..........'],
];
function makeBat(s) {
  return { type: 'bat', x: s.x, y: s.y - 7, w: 8, h: 7, vx: 0, vy: 0, dir: 1, hp: ENEMY.BAT_HP, flash: 0, kbT: -1, kbDir: 1, kbScale: 1, state: 'roost', t: 0, rx: s.x, ry: s.y - 7, room: s.room, ph: (s.x * 7) % 20 };
}
function updateBat(e) {
  const pl = game.player, dx = pl.x - e.x, dy = (pl.y - 10) - e.y, d = Math.sqrt(dx * dx + dy * dy);
  e.t++;
  if (e.kbT >= 0) { e.vx = e.kbDir * kbVel(e.kbT); if (++e.kbT >= FX.KNOCKBACK_FRAMES) e.kbT = -1; e.state = 'fly'; e.t = 0; }
  else if (e.state === 'roost') {
    if (d < ENEMY.BAT_WAKE && pl.state !== 'dead') { e.state = 'fly'; e.t = 0; sfx('bat'); }
  } else if (e.state === 'fly') {
    const s = ENEMY.BAT_SPEED / (d || 1);
    e.vx += (dx * s - e.vx) * 0.07; e.vy += (dy * s + Math.sin((e.t + e.ph) * 0.22) * 0.5 - e.vy) * 0.07;
    if (e.t > 210 || d > 175) e.state = 'return';
  } else {
    const ex = e.rx - e.x, ey = e.ry - e.y, ed = Math.sqrt(ex * ex + ey * ey) || 1;
    e.vx += (ex / ed * 0.8 - e.vx) * 0.08; e.vy += (ey / ed * 0.8 - e.vy) * 0.08;
    if (ed < 3) { e.state = 'roost'; e.vx = 0; e.vy = 0; e.x = e.rx; e.y = e.ry; }
  }
  if (e.state !== 'roost') { moveBox(e, e.vx, e.vy); if (Math.abs(e.vx) > 0.1) e.dir = e.vx > 0 ? 1 : -1; }
  if (e.state !== 'roost' && touchPlayer(e)) hurtPlayer(pl, 1, e.x);
}
function drawBat(e, cam) {
  const x = Math.round(e.x) - Math.round(cam.x), y = Math.round(e.y) - Math.round(cam.y), w = e.flash > 0;
  const rows = e.state === 'roost' ? BAT_ROOST : BAT_FLY[Math.floor((e.t + e.ph) / 4) % 3];
  const ox = e.state === 'roost' ? -4 : -5, oy = e.state === 'roost' ? -6 : -4;
  for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++) {
    const ch = rows[j][i];
    if (ch === '.') continue;
    px(x + ox + i, y + oy + j, w ? C.FLASH : ch === 'k' ? C.INK : ch === 'V' ? C.CRYS1 : C.CRYS0);
  }
  if (!w) { px(x - 1, y - (e.state === 'roost' ? 3 : 1), C.YELLOW); px(x + 1, y - (e.state === 'roost' ? 3 : 1), C.YELLOW); }
}

// ---- vine snake -------------------------------------------------------------------
function makeSnake(s) {
  const e = {
    type: 'snake', x: s.x, y: s.y, w: 6, h: 6, hp: ENEMY.SNAKE_HP, flash: 0, kbT: -1, kbDir: 1, kbScale: 1, state: 'idle', t: 0, room: s.room,
    ax: s.x, ay: s.y, hx: s.x, hy: s.y + ENEMY.SNAKE_LEN, lx: 0, ly: 0, dir: 1, ch: new Chain(7, ENEMY.SNAKE_LEN / 6), vineTop: s.y,
  };
  e.ch.reset(s.x, s.y, 0, 1);
  let n = 0; while (n < 14 && softTile(tileAt(Math.floor(s.x / TS), Math.floor(s.y / TS) - 1 - n))) n++;
  e.vineTop = s.y - n * TS;
  return e;
}
function updateSnake(e) {
  const pl = game.player, tx = e.ax + Math.sin(e.t * 0.045) * 3, ty = e.ay + ENEMY.SNAKE_LEN;
  e.t++;
  const d = Math.hypot(pl.x - e.hx, (pl.y - 12) - e.hy);
  if (e.state === 'idle') {
    e.hx += (tx - e.hx) * 0.12; e.hy += (ty - e.hy) * 0.12;
    if (d < ENEMY.SNAKE_WAKE && pl.state !== 'dead') { e.state = 'coil'; e.t = 0; e.dir = pl.x < e.ax ? -1 : 1; sfx('snake'); }
  } else if (e.state === 'coil') {
    e.hx += (e.ax - e.dir * 4 - e.hx) * 0.25; e.hy += (e.ay + ENEMY.SNAKE_LEN * 0.55 - e.hy) * 0.25;
    if (e.t > 18) {
      e.state = 'lunge'; e.t = 0;
      const ex = pl.x - e.hx, ey = (pl.y - 10) - e.hy, l = Math.hypot(ex, ey) || 1;
      e.lx = ex / l; e.ly = ey / l;
    }
  } else if (e.state === 'lunge') {
    e.hx += e.lx * ENEMY.SNAKE_LUNGE; e.hy += e.ly * ENEMY.SNAKE_LUNGE;
    if (e.t > 13 || Math.hypot(e.hx - e.ax, e.hy - e.ay) > ENEMY.SNAKE_LEN * 1.8) { e.state = 'retract'; e.t = 0; }
  } else {
    e.hx += (tx - e.hx) * 0.09; e.hy += (ty - e.hy) * 0.09;
    if (e.t > 40) e.state = 'idle';
  }
  const c = e.ch;
  c.step(e.ax, e.ay, 0.004 * gustAt(e.ax, game.t), 0.02, 0.9);
  c.x[1] = e.hx; c.y[1] = e.hy;
  for (let it = 0; it < 2; it++) for (let i = 2; i < c.n; i++) {
    const dx = c.x[i] - c.x[i - 1], dy = c.y[i] - c.y[i - 1], dd = Math.sqrt(dx * dx + dy * dy) || 0.001, k = (dd - c.seg) / dd;
    c.x[i] -= dx * k; c.y[i] -= dy * k;
  }
  if (pl.state !== 'dead') for (let i = 1; i < c.n; i++) {
    if (Math.abs(c.x[i] - pl.x) < 6 && c.y[i] > pl.y - pl.h - 2 && c.y[i] < pl.y + 1) { hurtPlayer(pl, 1, c.x[i]); break; }
  }
}
function drawSnake(e, cam) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y), w = e.flash > 0, c = e.ch;
  for (let y = e.vineTop; y < e.ay; y++) { const x = Math.round(e.ax - cx + Math.sin(y * 0.2) * 1.5); px(x, y - cy, C.JUNG2); px(x + 1, y - cy, C.JUNG1); if (y % 6 === 0) px(x - 1, y - cy, C.JUNG3); }
  for (let i = 1; i < c.n; i++) {
    line(c.x[i - 1] - cx, c.y[i - 1] - cy, c.x[i] - cx, c.y[i] - cy, w ? C.FLASH : C.JUNG3);
    line(c.x[i - 1] - cx, c.y[i - 1] - cy + 1, c.x[i] - cx, c.y[i] - cy + 1, w ? C.FLASH : (i & 1) ? C.JUNG4 : C.JUNG2);
  }
  const hx = Math.round(c.x[1]) - cx, hy = Math.round(c.y[1]) - cy;
  rect(hx - 1, hy - 1, 3, 3, w ? C.FLASH : C.JUNG4);
  if (!w) { px(hx + e.dir, hy - 1, C.RED); px(hx - e.dir, hy + 2, C.YELLOW); }
}

// ---- stone guardian -----------------------------------------------------------------
const STATUE_ROWS = [
  '....cccccc....', '...cddddddc...', '..cdeeeeeedc..', '..cdekkkkedc..', '..cdeeeeeedc..', '...cddddddc...', '..ccddddddcc..',
  '.cdeeeddddeedc', 'cdeeeddddddeed', 'cdeedddddddeed', 'cdeedddddddeed', 'cddcddddddcddc', 'cddcddddddcddc', 'cddcdddddddcdc', 'cdd.cdddddc.dc',
];
function makeStatue(s) {
  return {
    type: 'statue', x: s.x, y: s.y, w: 12, h: 24, vx: 0, vy: 0, onGround: true, dir: 1, hp: ENEMY.STATUE_HP, flash: 0, kbT: -1, kbDir: 1, kbScale: 0.3,
    state: 'dormant', t: 0, home: s.x, room: s.room, throwCd: 80, step: 0,
    legs: [{ fx: s.x - 3, fy: s.y, lift: 0, tx: 0 }, { fx: s.x + 3, fy: s.y, lift: 0, tx: 0 }],
  };
}
function updateStatue(e) {
  const pl = game.player, dx = pl.x - e.x, dy = pl.y - e.y;
  e.t++; if (e.throwCd > 0) e.throwCd--;
  if (e.kbT >= 0) { e.vx = e.kbDir * kbVel(e.kbT) * e.kbScale; if (++e.kbT >= FX.KNOCKBACK_FRAMES) e.kbT = -1; }
  else if (e.state === 'dormant') {
    e.vx = 0;
    if (Math.abs(dx) < ENEMY.STATUE_WAKE_DIST && Math.abs(dy) < 44 && pl.state !== 'dead') { e.state = 'waking'; e.t = 0; sfx('statue_wake'); addShake(2, 16); }
  } else if (e.state === 'waking') {
    e.vx = 0;
    if ((e.t & 3) === 0) addPart(PT.DUST, e.x + (vrng() - 0.5) * 14, e.y - 4 - vrng() * 18, 0, 0.3, 16, C.STONE4);
    if (e.t > 46) { e.state = 'walk'; e.t = 0; }
  } else if (e.state === 'walk') {
    const far = Math.abs(dx) > 240 || pl.state === 'dead';
    const tgt = far ? e.home : pl.x;
    const d = tgt - e.x;
    if (Math.abs(d) > 5) e.dir = d > 0 ? 1 : -1; else e.dir = 0;
    const edge = e.dir && !groundAt(e.x + e.dir * 9, e.y, 2, 2, false);
    e.vx = (e.dir && !edge && !e.hitWall) ? e.dir * ENEMY.STATUE_WALK : 0;
    if (far && Math.abs(d) < 6 && e.onGround) { e.state = 'dormant'; e.t = 0; }
    if (!far && e.throwCd === 0 && Math.abs(dx) > 56 && Math.abs(dx) < 210 && Math.abs(dy) < 60) { e.state = 'throw'; e.t = 0; e.dir = dx > 0 ? 1 : -1; }
  } else if (e.state === 'throw') {
    e.vx = 0;
    if (e.t === 28) {
      const ex = pl.x - e.x, ey = (pl.y - 10) - (e.y - 20), l = Math.hypot(ex, ey) || 1;
      game.projs.push({ type: 'rock', x: e.x + e.dir * 6, y: e.y - 20, vx: ex / l * PROJ.ROCK_SPEED * 1.6, vy: ey / l * PROJ.ROCK_SPEED * 1.6 - 0.6, life: 160, t: 0 });
      sfx('statue_throw'); e.throwCd = ENEMY.STATUE_THROW_EVERY;
    }
    if (e.t > 44) { e.state = 'walk'; e.t = 0; }
  }
  e.vy += MOVE.GRAVITY; if (e.vy > MOVE.MAX_FALL) e.vy = MOVE.MAX_FALL;
  moveBox(e, e.vx, e.vy);
  e.onGround = groundAt(e.x, e.y, e.w, e.h, false);
  if (e.onGround) e.vy = 0;
  for (let i = 0; i < 2; i++) {                          // heavy IK steps
    const l = e.legs[i], home = e.x + (i ? 4 : -4);
    if (l.lift > 0) { l.lift--; l.fx += (l.tx - l.fx) * 0.4; l.fy = e.y - Math.sin((1 - l.lift / 6) * Math.PI) * 3; if (l.lift === 0) { l.fy = e.y; sfx('statue_step', { vol: 0.8 }); addShake(1, 4); burst(PT.DUST, 3, l.fx, e.y, 0.6, 12, [C.STONE4, C.STONE3]); } }
    else {
      l.fy = e.y;
      if (Math.abs(l.fx - home) > 4 && ((i + e.step) & 1) === 0) { l.tx = home + e.vx * 5; l.lift = 6; e.step++; }
      else if (Math.abs(l.fx - home) > 8) l.fx = home;
    }
  }
  if (e.state !== 'dormant' && touchPlayer(e)) hurtPlayer(pl, 1, e.x);
}
function drawStatue(e, cam) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y), x = Math.round(e.x) - cx, y = Math.round(e.y) - cy, w = e.flash > 0;
  const sh = e.state === 'waking' ? ((e.t >> 1) & 1) : 0, by = y - 9 + sh;
  for (let i = 0; i < 2; i++) {
    const l = e.legs[i], k = ik2(x + (i ? 2 : -2), by - 2, l.fx - cx, l.fy - cy - 2, 5, 5, i ? -1 : 1);
    pthick2(x + (i ? 2 : -2), by - 2, k[0], k[1], w ? C.FLASH : C.STONE2); pthick2(k[0], k[1], k[2], k[3], w ? C.FLASH : C.STONE3);
    rect(Math.round(k[2]) - 2, Math.round(k[3]), 5, 2, w ? C.FLASH : C.STONE2);
  }
  const f = e.dir < 0;
  for (let j = 0; j < STATUE_ROWS.length; j++) for (let i = 0; i < 13; i++) {
    const ch = STATUE_ROWS[j][i];
    if (ch === '.') continue;
    let c = ch === 'c' ? C.STONE2 : ch === 'd' ? C.STONE3 : ch === 'e' ? C.STONE4 : C.INK;
    if (j === 3 && e.state !== 'dormant' && (i === 4 || i === 8)) c = C.YELLOW;         // the visor lights when it wakes
    px(x + (f ? 12 - i : i) - 6, by - 15 + j, w ? C.FLASH : c);
  }
  if (!w) { vline(x + (f ? -9 : 9), by - 24, 32, C.STONE3); px(x + (f ? -9 : 9), by - 25, C.STONE5); px(x + (f ? -9 : 9), by - 26, C.STONE5); }
}
function pthick2(x0, y0, x1, y1, c) { line(x0, y0, x1, y1, c); line(x0 + 1, y0, x1 + 1, y1, c); line(x0, y0 + 1, x1, y1 + 1, c); }

// ---- the Geode Warden (mini-boss) ------------------------------------------------------
function genBossSpr(awake, rage) {
  const key = 'boss_' + awake + '_' + rage;
  if (art.spr[key]) return art.spr[key];
  const s = mkSprite(52, 40), cx = 26, by = 39;
  for (let y = 0; y < 26; y++) for (let x = -24; x <= 24; x++) {
    const q = 1 - (x * x) / (24 * 24) - (y * y) / (26 * 26);
    if (q < 0) continue;
    const n = vnoise(x * 0.28 + 9, y * 0.28 + 3, 77);
    let c = n > 0.62 ? C.STONE1 : n < 0.36 ? C.INK2 : C.STONE0;
    if (Math.abs(n - 0.62) < 0.03) c = C.STONE2;
    if (y > 22) c = C.INK;
    sset(s, cx + x, by - 26 + y, c);
  }
  const cr = [[-15, 9, 13], [-7, 15, 22], [3, 18, 27], [12, 13, 18], [19, 7, 10]];
  for (const [x0, hw, hgt] of cr) for (let y = 0; y < hgt; y++) {
    const w = Math.max(0, Math.round(hw * (y / hgt) * 0.6));
    for (let x = -w; x <= w; x++) sset(s, cx + x0 + x, by - 27 - hgt + y, awake ? (x < 0 ? C.CRYS2 : x > 0 ? C.CRYS0 : C.CRYS1) : (x < 0 ? C.CRYS0 : x > 0 ? C.INK2 : C.STONE1));
  }
  if (awake) { sset(s, cx + 12, by - 12, rage ? C.RED : C.YELLOW); sset(s, cx + 13, by - 12, rage ? C.ORANGE : C.YELLOW); sset(s, cx + 18, by - 11, rage ? C.RED : C.YELLOW); }
  art.spr[key] = s;
  return s;
}
function makeBoss(s) {
  return {
    type: 'boss', x: s.x, y: s.y, w: ENEMY.BOSS_W, h: ENEMY.BOSS_H, vx: 0, vy: 0, onGround: true, dir: -1, hp: ENEMY.BOSS_HP, maxHp: ENEMY.BOSS_HP,
    flash: 0, kbT: -1, kbDir: 1, kbScale: 0.15, state: 'sleep', t: 0, room: s.room, home: s.x, cycle: 0, rage: false, hits: 0, shots: 0, bar: 0,
    legs: [-1, -0.4, 0.4, 1].map(k => ({ fx: s.x + k * 20, fy: s.y, lift: 0, tx: 0, k })), step: 0,
  };
}
function updateBoss(e) {
  const pl = game.player, R = rooms[e.room], dx = pl.x - e.x, dy = pl.y - e.y;
  e.t++;
  const rage = e.rage, sp = rage ? 1.35 : 1;
  if (e.state === 'sleep') {
    if (pl.x > R.x0 + 110 && pl.x < R.x1 - 60 && pl.state !== 'dead') { e.state = 'intro'; e.t = 0; }
  } else if (e.state === 'intro') {
    if ((e.t % 12) < 6) addShake(1, 3);
    if ((e.t & 3) === 0) addPart(PT.DUST, e.x + (vrng() - 0.5) * 44, e.y - 2, 0, -0.3, 20, C.STONE3);
    if (e.t === 24) { sfx('boss_roar'); addShake(4, 20); flashLight(e.x, e.y - 20, 60, 1, 14); AudioSys.setArea('boss'); }
    if (e.t > 80) { e.state = 'idle'; e.t = 0; }
  } else if (e.state === 'idle') {
    e.dir = dx > 0 ? 1 : -1;
    const edge = !groundAt(e.x + e.dir * 26, e.y, 2, 2, false);
    e.vx = (Math.abs(dx) > 30 && !edge && !e.hitWall) ? e.dir * ENEMY.BOSS_WALK * sp : 0;
    if (e.t > (rage ? 46 : 74)) {
      e.t = 0; e.vx = 0;
      const pick = e.cycle++ % 3;
      e.state = pick === 0 ? 'volley' : pick === 1 ? 'charge' : 'slam';
      if (Math.abs(dx) < 50 && pick !== 0) e.state = 'slam';
      if (e.state === 'volley') sfx('boss_shard', { pitch: 0.6 });
    }
  } else if (e.state === 'volley') {
    e.vx = 0; e.dir = dx > 0 ? 1 : -1;
    if (e.t === 34 || e.t === 60) {
      const n = rage ? 5 : 3, bx = e.x + e.dir * 10, by = e.y - 30, a0 = Math.atan2((pl.y - 12) - by, pl.x - bx);
      for (let i = 0; i < n; i++) { const a = a0 + (i - (n - 1) / 2) * 0.24; game.projs.push({ type: 'shard', x: bx, y: by, vx: Math.cos(a) * PROJ.SHARD_SPEED, vy: Math.sin(a) * PROJ.SHARD_SPEED, life: 200, t: 0 }); }
      sfx('boss_shard'); flashLight(bx, by, 34, 1, 8); addShake(2, 6);
    }
    if (e.t > 84) { e.state = 'idle'; e.t = 0; }
  } else if (e.state === 'charge') {
    if (e.t < 26) { e.vx = -e.dir * 0.3; if ((e.t & 3) === 0) addPart(PT.DUST, e.x - e.dir * 20, e.y, -e.dir * 0.5, -0.4, 14, C.STONE4); }
    else if (e.t === 26) { e.vx = e.dir * ENEMY.BOSS_CHARGE * sp; sfx('boss_roar', { pitch: 1.3, vol: 0.7 }); }
    else if (e.hitWall || e.t > 130) {
      if (e.hitWall) { addShake(4, 14); sfx('boss_slam'); burst(PT.DEBRIS, 14, e.x + e.dir * 22, e.y - 12, 2.2, 30, [C.STONE4, C.STONE3, C.STONE2]); }
      e.vx = 0; e.state = 'stun'; e.t = 0;
    }
  } else if (e.state === 'stun') {
    e.vx = 0;
    if (e.t > (rage ? 40 : 60)) { e.state = 'idle'; e.t = 0; }
  } else if (e.state === 'slam') {
    if (e.t === 14 && e.onGround) { e.vy = -5.4; e.vx = Math.max(-3.2, Math.min(3.2, dx / 26)); e.onGround = false; sfx('boss_roar', { pitch: 1.5, vol: 0.6 }); }
    if (e.t > 14 && e.onGround && e.t > 20) {
      addShake(5, 16); sfx('boss_slam'); flashLight(e.x, e.y - 6, 50, 1, 10);
      burst(PT.DEBRIS, 18, e.x, e.y, 2.6, 34, [C.STONE4, C.STONE3, C.CRYS1]);
      for (const s of [-1, 1]) game.projs.push({ type: 'wave', x: e.x + s * 22, y: e.y, vx: s * PROJ.SPIKE_WAVE_SPEED * sp, life: 44, t: 0 });
      e.vx = 0; e.state = 'idle'; e.t = 0;
    }
    if (e.t > 120) { e.state = 'idle'; e.t = 0; }
  } else if (e.state === 'dying') {
    e.vx = 0;
    if (e.t % 11 === 1 && e.t < 100) {
      const ex = e.x + (vrng() - 0.5) * 40, ey = e.y - 6 - vrng() * 30;
      burst(PT.DEBRIS, 12, ex, ey, 2.6, 30, [C.CRYS2, C.CRYS1, C.CRYS0, C.WHITE]); burst(PT.SPARK, 8, ex, ey, 2.0, 24, [C.WHITE, C.CRYS2]);
      flashLight(ex, ey, 46, 1, 9); addShake(3, 8); game.freeze = 3; sfx('explosion', { vol: 0.7 });
    }
    if (e.t === 104) {
      burst(PT.DEBRIS, 60, e.x, e.y - 16, 4.2, 70, [C.CRYS2, C.CRYS1, C.CRYS0, C.STONE2, C.WHITE]); burst(PT.SPARK, 30, e.x, e.y - 16, 3.4, 50, [C.WHITE, C.CRYS2]);
      flashLight(e.x, e.y - 16, 110, 1, 18); addShake(FX.BIG_SHAKE_PX + 1, 26); game.freeze = FX.KILL_FREEZE; sfx('boss_die');
      const bd = gates.find(g => g.id === 'boss_door'); bd.open = true; sfx('gate'); AudioSys.setArea('crystal');
      e.dead = true; game.bossBar = 0; game.bossDead = true;
    }
  }
  if (e.kbT >= 0) { if (++e.kbT >= FX.KNOCKBACK_FRAMES) e.kbT = -1; }
  if (e.state !== 'sleep') {
    e.vy += MOVE.GRAVITY; if (e.vy > MOVE.MAX_FALL) e.vy = MOVE.MAX_FALL;
    moveBox(e, e.vx, e.vy);
    e.onGround = groundAt(e.x, e.y, e.w, e.h, false);
    if (e.onGround && e.vy > 0) e.vy = 0;
    if (Math.abs(e.vx) > 0.05 || e.state === 'slam') e.dir = e.vx !== 0 ? (e.vx > 0 ? 1 : -1) : e.dir;
  }
  for (let i = 0; i < 4; i++) {                          // four IK legs
    const l = e.legs[i], home = e.x + l.k * 21;
    if (l.lift > 0) { l.lift--; l.fx += (l.tx - l.fx) * 0.4; l.fy = e.y - Math.sin((1 - l.lift / 6) * Math.PI) * 5; if (l.lift === 0) { l.fy = e.y; addShake(1, 3); } }
    else {
      l.fy = e.y;
      if (Math.abs(l.fx - home) > 6 && ((i + e.step) & 1) === 0) { l.tx = home + e.vx * 6; l.lift = 6; e.step++; }
      else if (Math.abs(l.fx - home) > 12) l.fx = home;
    }
  }
  if (e.state !== 'sleep' && e.state !== 'dying' && e.state !== 'intro' && touchPlayer(e)) hurtPlayer(pl, 1, e.x);
  if (e.state !== 'sleep' && e.state !== 'dying') game.bossBar = e.hp;
}
function hitBoss(e, dir) {
  if (e.state === 'sleep') { e.state = 'intro'; e.t = 0; }
  if (e.state === 'dying') return;
  e.hp--; e.flash = FX.FLASH_FRAMES; e.hits++;
  game.freeze = FX.HIT_FREEZE; addShake(2, 6); sfx('hit', { pitch: 0.8 });
  burst(PT.DEBRIS, 7, e.x - dir * 20, e.y - 14, 2.0, 22, [C.CRYS2, C.CRYS1, C.STONE3, C.WHITE]); flashLight(e.x - dir * 20, e.y - 14, 30, 1, 6);
  if (e.hp <= e.maxHp / 2 && !e.rage) { e.rage = true; sfx('boss_roar'); addShake(4, 16); flashLight(e.x, e.y - 20, 80, 1, 14); }
  if (e.hp <= 0) { e.state = 'dying'; e.t = 0; e.vx = 0; game.freeze = FX.KILL_FREEZE; sfx('kill'); }
}
function drawBoss(e, cam) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y), x = Math.round(e.x) - cx, y = Math.round(e.y) - cy, w = e.flash > 0;
  const awake = e.state !== 'sleep', bob = awake ? ((e.t >> 3) & 1) : 0;
  const by = y - 8 - bob - (e.state === 'volley' ? 3 : 0) - (e.state === 'charge' && e.t < 26 ? 0 : 0);
  for (let i = 0; i < 4; i++) {
    const l = e.legs[i], hx = x + l.k * 14, hy = by - 6, k = ik2(hx, hy, l.fx - cx, l.fy - cy - 2, 9, 9, l.k < 0 ? 1 : -1);
    pthick2(hx, hy, k[0], k[1], w ? C.FLASH : C.STONE1); pthick2(k[0], k[1], k[2], k[3], w ? C.FLASH : awake ? C.CRYS1 : C.STONE0);
    rect(Math.round(k[2]) - 2, Math.round(k[3]), 5, 2, w ? C.FLASH : awake ? C.CRYS2 : C.STONE1);
  }
  const s = genBossSpr(awake, e.rage), f = e.dir < 0;
  const blink = e.state === 'dying' && (e.t & 2);
  if (w || blink) sprC(s, x - 26, by - 39, C.FLASH, f); else sprF(s, x - 26, by - 39, f);
}

// ---- projectiles ------------------------------------------------------------------------
function updateProjs() {
  const p = game.player, list = game.projs;
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    q.t++; q.life--;
    let dead = q.life <= 0;
    if (q.type === 'shard') {
      q.x += q.vx; q.y += q.vy;
      if (solidAt(q.x, q.y)) { dead = true; burst(PT.DEBRIS, 4, q.x, q.y, 1.2, 14, [C.CRYS2, C.CRYS1]); }
    } else if (q.type === 'rock') {
      q.vy += 0.1; q.x += q.vx; q.y += q.vy;
      if (solidAt(q.x, q.y)) { dead = true; burst(PT.DEBRIS, 6, q.x, q.y, 1.5, 18, [C.STONE4, C.STONE3]); }
    } else { q.x += q.vx; if (solidAt(q.x, q.y - 2)) dead = true; }
    if (!dead && p.state !== 'dead' && Math.abs(q.x - p.x) < 7 && q.y > p.y - p.h - 2 && q.y < p.y + 2) { hurtPlayer(p, 1, q.x - q.vx); dead = true; }
    if (dead) { list[i] = list[list.length - 1]; list.pop(); }
  }
}
function drawProjs(cam) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y);
  for (const q of game.projs) {
    const x = Math.round(q.x) - cx, y = Math.round(q.y) - cy;
    if (q.type === 'shard') {
      const f = (q.t >> 2) & 1;                              // 90-degree steps, never rotated
      if (f) { px(x, y - 2, C.CRYS2); px(x, y - 1, C.WHITE); px(x - 1, y, C.CRYS2); px(x, y, C.WHITE); px(x + 1, y, C.CRYS1); px(x, y + 1, C.CRYS1); px(x, y + 2, C.CRYS0); }
      else { px(x - 2, y, C.CRYS2); px(x - 1, y, C.WHITE); px(x, y - 1, C.CRYS2); px(x, y, C.WHITE); px(x, y + 1, C.CRYS1); px(x + 1, y, C.CRYS1); px(x + 2, y, C.CRYS0); }
      stampLight(x, y, 14, 1);
    } else if (q.type === 'rock') {
      rect(x - 2, y - 2, 4, 4, C.STONE3); px(x - 2, y - 2, C.STONE5); px(x - 1, y - 2, C.STONE5); px(x - 2, y - 1, C.STONE5); px(x + 1, y + 1, C.STONE1); px(x - 2, y + 1, C.STONE1); px(x + 1, y - 2, C.STONE1);
    } else {
      const h = Math.min(9, 2 + q.t);
      for (let j = 0; j < h; j++) { const w = Math.floor(j / 3); for (let i = -w; i <= w; i++) px(x + i, y - 1 - j, i < 0 ? C.CRYS2 : i > 0 ? C.CRYS0 : C.CRYS1); }
      px(x, y - h, C.WHITE);
      if (q.t < 12) stampLight(x, y - 4, 16, 1);
    }
  }
}

// ---- items, shrines, levers ----------------------------------------------------------------
function makeItem(s) {
  const t = s.type;
  return { type: t, x: s.x, y: s.y, room: s.room, t: (s.x * 3) % 60, taken: false, lit: false, on: false, gateIdx: s.gateIdx, w: 8, h: 10 };
}
function updateItems(room) {
  const p = game.player;
  for (const e of game.ents) {
    if (e.room !== room || e.taken) continue;
    e.t++;
    if (e.type === 'shard') {
      if ((e.t % 40) === 0) addPart(PT.GLINT, e.x + (vrng() - 0.5) * 8, e.y - 8 + (vrng() - 0.5) * 8, 0, 0, 10, C.WHITE);
      if (p.state !== 'dead' && Math.abs(p.x - e.x) < 9 && Math.abs((p.y - 10) - (e.y - 8)) < 13) {
        e.taken = true; p.maxHp++; p.hp = p.maxHp; sfx('pickup');
        burst(PT.GLINT, 8, e.x, e.y - 8, 1.2, 22, [C.PINKL, C.WHITE, C.TEAL1]); flashLight(e.x, e.y - 8, 40, 2, 12);
        game.msg = { text: 'RELIC SHARD   LIFE +1', t: 150 };
      }
    } else if (e.type === 'relic') {
      if ((e.t % 10) === 0) addPart(PT.SPARK, e.x + (vrng() - 0.5) * 12, e.y - 12, (vrng() - 0.5) * 0.4, -0.6, 30, vrng() < 0.5 ? C.TEAL1 : C.WHITE);
      if (p.state !== 'dead' && Math.abs(p.x - e.x) < 10 && Math.abs(p.y - e.y) < 16) {
        e.taken = true; p.grapple = true; sfx('relic'); addShake(3, 14);
        burst(PT.GLINT, 20, e.x, e.y - 12, 2.2, 46, [C.TEAL1, C.WHITE, C.YELLOW]); flashLight(e.x, e.y - 12, 90, 2, 30);
        const rd = gates.find(g => g.id === 'relic_door'); rd.open = false; sfx('gate'); addShake(2, 10);
        game.msg = { text: 'THE RELIC WAKES   GRAPPLE: K   AIM + K   W/S REEL', t: 420 };
        game.wipe = { t: 0, dur: 50, kind: 'light' };
      }
    } else if (e.type === 'plume') {
      if ((e.t % 12) === 0) addPart(PT.SPRAY, e.x + (vrng() - 0.5) * 10, e.y - 8, (vrng() - 0.5) * 0.3, -0.5, 26, C.WHITE);
      if (p.state !== 'dead' && Math.abs(p.x - e.x) < 10 && Math.abs(p.y - e.y) < 16) {
        e.taken = true; p.dbl = true; sfx('plume');
        burst(PT.GLINT, 16, e.x, e.y - 10, 2.0, 40, [C.WHITE, C.MIST, C.TEAL1]); flashLight(e.x, e.y - 10, 70, 2, 24);
        game.msg = { text: 'GALE PLUME   DOUBLE JUMP: JUMP AGAIN IN THE AIR', t: 360 };
      }
    } else if (e.type === 'shrine') {
      if (p.state !== 'dead' && Math.abs(p.x - e.x) < 9 && Math.abs(p.y - e.y) < 6) {
        const cp = game.checkpoint;
        if (!e.lit || cp.x !== e.x || cp.y !== e.y || p.hp < p.maxHp) {
          e.lit = true; game.checkpoint = { x: e.x, y: e.y, room: e.room }; p.hp = p.maxHp;
          sfx('shrine'); flashLight(e.x, e.y - 14, 70, 2, 24);
          burst(PT.SPARK, 16, e.x, e.y - 14, 1.4, 40, [C.TEAL1, C.WHITE]);
          game.tod.clock = 0; game.tod.phase = (game.tod.phase + 1) & 3; game.wipe = { t: 0, dur: 56, kind: 'save' };
          game.msg = { text: 'SHRINE   RESTED UNTIL ' + TOD_NAMES[game.tod.phase], t: 170 };
        }
      }
    }
  }
}
function drawItem(e, cam, t) {
  const x = Math.round(e.x) - Math.round(cam.x), y = Math.round(e.y) - Math.round(cam.y);
  if (e.type === 'shard') {
    const b = Math.round(Math.sin(t * 3 + e.x) * 2);
    spr(art.spr.shard, x - 2, y - 10 + b);
    if (((e.t >> 3) & 3) === 0) px(x + 3, y - 9 + b, C.WHITE);
  } else if (e.type === 'relic') {
    const b = Math.round(Math.sin(t * 2) * 2);
    rect(x - 5, y - 3, 11, 3, C.STONE2); rect(x - 3, y - 6, 7, 3, C.STONE3); px(x - 3, y - 6, C.STONE5);
    spr(art.spr.relic, x - 3, y - 16 + b);
    if ((e.t & 15) < 8) { px(x - 5, y - 15 + b, C.WHITE); px(x + 5, y - 12 + b, C.WHITE); }
  } else if (e.type === 'plume') {
    const b = Math.round(Math.sin(t * 2.4) * 2);
    rect(x - 4, y - 3, 9, 3, C.STONE2); rect(x - 2, y - 5, 5, 2, C.STONE3);
    spr(art.spr.plume, x - 3, y - 14 + b);
  } else if (e.type === 'shrine') {
    spr(art.spr.shrine[e.lit ? (Math.floor(t * 6) & 1) : 0], x - 6, y - 15);
    if (e.lit) { px(x, y - 12, C.WHITE); px(x - 1, y - 11, C.TEAL1); px(x + 1, y - 11, C.TEAL1); }
  } else if (e.type === 'lever') {
    spr(art.spr.lever[e.on ? 1 : 0], x - 3, y - 9);
  }
}

// ---- gates, breakable walls, crumbling floors ----------------------------------------------------
function updateGates() {
  for (const g of gates) {
    const tgt = g.open ? 1 : 0;
    if (g.anim !== tgt) { g.anim += (tgt > g.anim ? 1 : -1) / 36; if ((g.anim > tgt) !== (tgt === 1)) g.anim = tgt; }
  }
}
function drawGate(g, cam) {
  const x0 = g.x0 - Math.round(cam.x), y0 = g.y0 - Math.round(cam.y), vis = 1 - g.anim;
  if (vis <= 0.02 || x0 > W || x0 + g.w < 0 || y0 > H || y0 + g.h < 0) return;
  if (g.kind === 'hatch') {
    const ww = Math.round(g.w * vis);
    rect(x0, y0, ww, g.h, C.STONE2); rect(x0, y0, ww, 2, C.STONE5); rect(x0, y0 + g.h - 2, ww, 2, C.STONE0);
    for (let i = 6; i < ww - 3; i += 9) { rect(x0 + i, y0 + 4, 3, g.h - 8, C.STONE3); px(x0 + i, y0 + 4, C.STONE5); }
    rect(x0 + ww - 2, y0, 2, g.h, C.INK);
  } else if (g.kind === 'crystal') {
    for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
      if (BAYER4[(i & 3) | ((j & 3) << 2)] >= vis * 16) continue;
      const n = hash2(i >> 1, j >> 2, 91);
      px(x0 + i, y0 + j, n < 0.3 ? C.CRYS2 : n < 0.7 ? C.CRYS1 : C.CRYS0);
    }
    for (let i = 0; i < g.w; i += 5) vline(x0 + i, y0, Math.round(g.h * vis), C.CRYS2);
  } else {
    const hh = Math.round(g.h * vis);
    for (let i = 2; i < g.w; i += 5) { vline(x0 + i, y0, hh, C.STONE3); vline(x0 + i + 1, y0, hh, C.STONE1); }
    for (let j = 4; j < hh; j += 9) { hline(x0, y0 + j, g.w, C.STONE2); hline(x0, y0 + j + 1, g.w, C.STONE0); }
    hline(x0, y0 + hh - 1, g.w, C.STONE5);
  }
}
function strikeWorld(sb, p) {
  // levers
  for (const e of game.ents) {
    if (e.type !== 'lever' || e.room !== game.room || e.on) continue;
    if (e.x + 5 > sb.x0 && e.x - 5 < sb.x1 && e.y > sb.y0 && e.y - 10 < sb.y1) {
      e.on = true; const g = gates[e.gateIdx]; g.open = true;
      sfx('lever'); sfx('gate'); addShake(2, 10); burst(PT.DEBRIS, 6, e.x, e.y - 6, 1.4, 18, [C.STONE4, C.BARK3]);
      flashLight(e.x, e.y - 6, 22, 0, 6);
    }
  }
  // breakable walls: two blows open the whole connected block
  const tx0 = Math.floor(sb.x0 / TS), tx1 = Math.floor(sb.x1 / TS), ty0 = Math.floor(sb.y0 / TS), ty1 = Math.floor(sb.y1 / TS);
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (tileAt(tx, ty) !== T.BREAK) continue;
    const key = ty * GW + tx;
    if (p.strikeHit.includes(key)) continue;
    p.strikeHit.push(key);
    game.breakHits = (game.breakHits || 0) + 1;
    burst(PT.DEBRIS, 8, (tx + 0.5) * TS, (ty + 0.5) * TS, 1.8, 24, [C.STONE4, C.STONE3, C.STONE2]);
    addShake(2, 6); sfx('hit', { pitch: 0.7 });
    if (game.breakHits >= 2) {
      const stack = [[tx, ty]];
      while (stack.length) {
        const [x, y] = stack.pop();
        if (tileAt(x, y) !== T.BREAK) continue;
        tmap[y * GW + x] = T.EMPTY;
        burst(PT.DEBRIS, 10, (x + 0.5) * TS, (y + 0.5) * TS, 2.4, 40, [C.STONE4, C.STONE3, C.STONE2, C.STONE1]);
        for (let i = 0; i < 3; i++) addPart(PT.SMOKE, (x + 0.5) * TS + (vrng() - 0.5) * 10, (y + 0.5) * TS, (vrng() - 0.5) * 0.3, -0.3, 34, C.STONE3);
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      const r = rooms[game.room]; r.art = null;                // rebuild the room's tile art
      sfx('break'); addShake(FX.SHAKE_PX + 1, 12); flashLight((tx + 0.5) * TS, (ty + 0.5) * TS, 36, 0, 8);
      game.breakHits = 0;
    }
    return;
  }
  // the bell
  for (const e of game.ents) if (e.type === 'bell' && e.room === game.room && Math.abs(e.bx - (sb.x0 + sb.x1) / 2) < 16 && Math.abs(e.by - (sb.y0 + sb.y1) / 2) < 22 && !p.strikeHit.includes(e)) {
    p.strikeHit.push(e); e.vx += p.face * 1.6; sfx('boss_shard', { pitch: 0.5, vol: 0.9 }); addShake(1, 5);
    burst(PT.GLINT, 4, e.bx, e.by, 1.0, 16, [C.YELLOW, C.WHITE]);
  }
}
function updateCrumbles(room) {
  const p = game.player, tx0 = room.gx * CW, ty0 = room.gy * CH;
  for (let j = 0; j < room.gh; j++) for (let i = 0; i < room.gw; i++) {
    const idx = (ty0 + j) * GW + tx0 + i;
    if (tmap[idx] !== T.CRUMBLE) continue;
    const st = cst[idx], x = (tx0 + i) * TS, y = (ty0 + j) * TS;
    if (st === 0) {
      if (p.onGround && Math.abs(p.y - y) < 1 && Math.abs(p.x - (x + 7)) < 11) { cst[idx] = 1; ctm[idx] = 26; sfx('crumble', { vol: 0.5 }); }
    } else if (st === 1) {
      if (--ctm[idx] === 0) {
        cst[idx] = 2; ctm[idx] = 300; sfx('crumble');
        burst(PT.DEBRIS, 12, x + 7, y + 7, 1.6, 30, [C.STONE4, C.STONE3, C.KHAKI]);
      } else if ((ctm[idx] & 3) === 0) addPart(PT.DUST, x + vrng() * 15, y + 14, 0, 0.4, 12, C.STONE4);
    } else if (--ctm[idx] === 0) {
      if (!(Math.abs(p.x - (x + 7)) < 12 && p.y > y - 2 && p.y - p.h < y + 15)) { cst[idx] = 0; burst(PT.DUST, 4, x + 7, y + 7, 0.4, 10, [C.STONE4]); }
      else ctm[idx] = 20;
    }
  }
}

// ---- ropes: swinging vines, banners, the bell ------------------------------------------------------------
function makeRope(d) {
  const n = Math.max(4, Math.round(d.len / 5)), seg = d.len / (n - 1);
  const e = { type: d.kind === 'swing' ? 'rope' : d.kind, x: d.x, y: d.y, len: d.len, room: d.room, ch: new Chain(n, seg), grab: -1, t: (d.x * 5) % 40, vx: 0 };
  e.ch.reset(d.x, d.y, 0, 1);
  if (e.type === 'bell') { e.bx = d.x; e.by = d.y + d.len + 5; }
  return e;
}
function updateRope(e) {
  const p = game.player, c = e.ch;
  e.t++;
  const wind = (gustAt(e.x, game.t) * 0.05 + 0.008) * Math.sin(e.t * 0.05 + e.x);
  c.step(e.x, e.y, wind, 0.06, 0.985);
  if (e.type === 'rope') {
    if (p.state === 'swing' && p.ropeKind === 'vine' && p.ropeObj === e) {
      const hx = p.x + p.face * 2, hy = p.y - 15, n = c.n;
      for (let i = 1; i < n; i++) {                          // the vine follows the hand, the rest hangs below it
        const k = i / (n - 1);
        if (i * c.seg <= p.rope + 2) { c.x[i] = e.x + (hx - e.x) * k * (p.rope / e.len) * ((n - 1) / n) * (n / (n - 1)); c.y[i] = e.y + (hy - e.y) * (i * c.seg / p.rope); }
      }
      for (let it = 0; it < 2; it++) for (let i = 2; i < n; i++) {
        const dx = c.x[i] - c.x[i - 1], dy = c.y[i] - c.y[i - 1], dd = Math.sqrt(dx * dx + dy * dy) || 0.001, k = (dd - c.seg) / dd;
        c.x[i] -= dx * k; c.y[i] -= dy * k;
      }
    } else if (p.state === 'normal' && p.kbT < 0 && game.inp.up && !p.hook) {
      // grab the vine when the hand is close to it
      for (let i = 1; i < c.n; i++) {
        const dx = c.x[i] - p.x, dy = c.y[i] - (p.y - 14);
        if (dx * dx + dy * dy < 49 && i * c.seg > 14) {
          p.state = 'swing'; p.ropeKind = 'vine'; p.ropeObj = e; p.anchor = { x: e.x, y: e.y };
          p.rope = Math.max(20, Math.min(e.len, Math.hypot(p.x - e.x, (p.y - 14) - e.y)));
          p.vx *= 0.6; p.vy *= 0.6; p.jumping = false; sfx('jump', { pitch: 0.8, vol: 0.5 });
          break;
        }
      }
    }
  } else if (e.type === 'banner') {
    c.step(e.x + 1, e.y - 24, wind * 2.2, 0.03, 0.96);
  } else if (e.type === 'bell') {
    c.x[c.n - 1] += e.vx; e.vx *= 0.94;
    e.bx = c.x[c.n - 1]; e.by = c.y[c.n - 1] + 5;
  }
}
function drawRope(e, cam) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y), c = e.ch;
  if (e.type === 'rope') {
    for (let i = 1; i < c.n; i++) {
      line(c.x[i - 1] - cx, c.y[i - 1] - cy, c.x[i] - cx, c.y[i] - cy, C.JUNG2);
      line(c.x[i - 1] - cx + 1, c.y[i - 1] - cy, c.x[i] - cx + 1, c.y[i] - cy, C.JUNG1);
      if (i & 1) { const dx = swayOffset(c.x[i], game.t, i); spr(i % 4 === 1 ? art.spr.leaf : art.spr.leaf2, Math.round(c.x[i]) - cx - 1 + dx, Math.round(c.y[i]) - cy - 1); }
    }
    px(Math.round(c.x[c.n - 1]) - cx, Math.round(c.y[c.n - 1]) - cy, C.JUNG5);
  } else if (e.type === 'banner') {
    for (let i = 0; i < c.n; i++) {
      const x = Math.round(c.x[i]) - cx, y = Math.round(c.y[i]) - cy;
      rect(x, y, 3, 5, C.RED); px(x + 1, y + 1, C.YELLOW); if (i === c.n - 1) { px(x, y + 5, C.RED); px(x + 2, y + 5, C.RED); }
    }
  } else {
    for (let i = 1; i < c.n; i++) line(c.x[i - 1] - cx, c.y[i - 1] - cy, c.x[i] - cx, c.y[i] - cy, C.BARK2);
    spr(art.spr.bell, Math.round(c.x[c.n - 1]) - cx - 3, Math.round(c.y[c.n - 1]) - cy);
  }
}

// ---- waterfalls ---------------------------------------------------------------------------------------
function updateWaterfalls(room) {
  for (const w of waterfalls) {
    if (w.room !== room.idx) continue;
    if (vrng() < 0.5) addPart(PT.SPRAY, w.x + vrng() * 14, w.y1 - 1, (vrng() - 0.5) * 1.4, -1.2 - vrng(), 22, vrng() < 0.5 ? C.WHITE : C.PALE);
    if (vrng() < 0.12) addPart(PT.MIST, w.x + vrng() * 14, w.y1 - 4, (vrng() - 0.5) * 0.3, -0.08, 90, C.MIST, 12);
  }
}
function drawWaterfalls(room, cam, t) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y);
  for (const w of waterfalls) {
    if (w.room !== room.idx) continue;
    const x0 = w.x - cx, yA = Math.max(w.y0, cy), yB = Math.min(w.y1, cy + H), scroll = Math.floor(t * 120);   // 2 px per frame, downward
    for (let y = yA; y < yB; y++) {
      const sy = y - cy;
      for (let i = 0; i < 15; i++) {
        const k = hash2(i, Math.floor((y - scroll) / 7), w.x), k2 = hash2(i >> 1, Math.floor((y - scroll) / 3), w.x + 5);
        let c = i === 0 || i === 14 ? C.STEEL : k < 0.22 ? C.PALE : k < 0.5 ? C.TEAL1 : C.TEAL0;
        if (k2 < 0.12 && i > 0 && i < 14) c = C.WHITE;
        px(x0 + i, sy, c);
      }
    }
  }
}

function spawnEntities() {
  game.ents = []; game.projs = [];
  for (const s of spawns) {
    if (s.type === 'player') continue;
    if (s.type === 'beetle' || s.type === 'bat' || s.type === 'snake' || s.type === 'statue' || s.type === 'boss') continue;
    if (s.type === 'shard' || s.type === 'relic' || s.type === 'plume' || s.type === 'shrine' || s.type === 'lever') { if (!game.taken[s.type + s.x + '_' + s.y]) game.ents.push(makeItem(s)); continue; }
  }
  for (const d of decos) if (d.kind === 'swing' || d.kind === 'banner' || d.kind === 'bell') game.ents.push(makeRope(d));
  spawnCreatures();
}
function spawnCreatures() {
  game.ents = game.ents.filter(e => e.type !== 'beetle' && e.type !== 'bat' && e.type !== 'snake' && e.type !== 'statue' && e.type !== 'boss');
  for (const s of spawns) {
    if (s.type === 'beetle') game.ents.push(makeBeetle(s));
    else if (s.type === 'bat') game.ents.push(makeBat(s));
    else if (s.type === 'snake') game.ents.push(makeSnake(s));
    else if (s.type === 'statue') game.ents.push(makeStatue(s));
    else if (s.type === 'boss' && !game.bossDead) game.ents.push(makeBoss(s));
  }
}
function updateEnts() {
  const room = game.room, p = game.player;
  const sb = strikeBox(p);
  if (sb) strikeWorld(sb, p);
  for (let i = 0; i < game.ents.length; i++) {
    const e = game.ents[i];
    if (e.room !== room || e.dead) continue;
    if (e.flash > 0) e.flash--;
    switch (e.type) {
      case 'beetle': updateBeetle(e); break;
      case 'bat': updateBat(e); break;
      case 'snake': updateSnake(e); break;
      case 'statue': updateStatue(e); break;
      case 'boss': updateBoss(e); break;
      case 'rope': case 'banner': case 'bell': updateRope(e); break;
      default: break;
    }
    if (sb && e.hp && !e.dead && !p.strikeHit.includes(e) && e.x + e.w / 2 > sb.x0 && e.x - e.w / 2 < sb.x1 && e.y > sb.y0 && e.y - e.h < sb.y1) {
      p.strikeHit.push(e);
      if (e.type === 'boss') hitBoss(e, p.face); else hitEntity(e, MOVE.STRIKE_DAMAGE, p.face);
      if (game.freeze > 0) break;
    }
  }
  updateItems(room);
  updateCrumbles(rooms[room]);
  updateWaterfalls(rooms[room]);
  updateProjs();
}
function drawEnts(cam, t, layer) {
  const room = game.room;
  for (const e of game.ents) {
    if (e.room !== room || e.dead) continue;
    const sx = e.x - cam.x, sy = e.y - cam.y;
    if (sx < -70 || sx > W + 70 || sy < -90 || sy > H + 90) continue;
    if (layer === 0) {
      if (e.type === 'rope' || e.type === 'banner' || e.type === 'bell') drawRope(e, cam);
      else if (e.type === 'shard' || e.type === 'relic' || e.type === 'plume' || e.type === 'shrine' || e.type === 'lever') drawItem(e, cam, t);
    } else {
      if (e.type === 'beetle') drawBeetle(e, cam);
      else if (e.type === 'bat') drawBat(e, cam);
      else if (e.type === 'snake') drawSnake(e, cam);
      else if (e.type === 'statue') drawStatue(e, cam);
      else if (e.type === 'boss') drawBoss(e, cam);
    }
  }
}
