// ============================================================================
// THE EXPLORER — about 24 px tall, scarf and short cloak on verlet chains, legs
// on two-bone IK. Run, jump (coyote + buffer + variable height), wall-slide and
// wall-jump, climb vines and swinging vines, strike with a short staff, and
// once the relic is found: fire the grapple, latch rings / roots and swing with
// real pendulum momentum.
// ============================================================================
function approach(v, t, d) { return v < t ? Math.min(t, v + d) : Math.max(t, v - d); }
function kbVel(t) { const k = 1 - t / FX.KNOCKBACK_FRAMES; return 3.765 * k * k; }   // 12 px over 8 frames, easing out
function waterDepth(x, y) {
  const r = game.roomObj;
  if (!r) return 0;
  for (let i = 0; i < r.waters.length; i++) { const w = r.waters[i]; if (x >= w.x0 && x < w.x1 && y > w.y) return Math.min(w.depth, y - w.y); }
  return 0;
}
function vineAt(x, y) { return tileAt(Math.floor(x / TS), Math.floor(y / TS)) === T.VINE; }

function makePlayer(x, y) {
  const p = {
    x, y, vx: 0, vy: 0, w: MOVE.PLAYER_W, h: MOVE.PLAYER_H, face: 1,
    onGround: false, hitWall: 0, hitCeil: false, landed: false, dropThrough: 0,
    coyote: 0, buffer: 0, jumping: false, airJumps: 0, wallLock: 0, lastWall: 0, sliding: 0, wj: false, wjDir: 0,
    state: 'normal', vineX: 0, climbT: 0,
    hook: null, anchor: null, rope: 0, ropeKind: '', grapCd: 0,
    strike: 0, strikeCd: 0, strikeHit: [],
    hp: MOVE.HEALTH_START, maxHp: MOVE.HEALTH_START, invuln: 0, flash: 0, kbT: -1, kbDir: 1, deadT: 0,
    inWater: false, swim: false, runPhase: 0, animT: 0, lastStep: 0,
    grapple: false, dbl: false, safeX: x, safeY: y, safeT: 0,
    scarf: [new Chain(6, 2.1), new Chain(5, 2.1)], cloak: [new Chain(5, 2.4)],
  };
  for (const c of p.scarf) c.reset(x, y - 18, -0.6, 0.4);
  for (const c of p.cloak) c.reset(x, y - 16, -0.2, 1);
  return p;
}

function sfx(n, o) { AudioSys.sfx(n, o); }

function updatePlayer(p) {
  const M = MOVE, inp = game.inp;
  p.animT++;
  if (p.invuln > 0) p.invuln--;
  if (p.strikeCd > 0) p.strikeCd--;
  if (p.wallLock > 0) p.wallLock--;
  if (p.dropThrough > 0) p.dropThrough--;
  if (p.flash > 0) p.flash--;
  if (p.grapCd > 0) p.grapCd--;
  if (p.state === 'dead') {
    p.deadT++; p.vy += M.GRAVITY; if (p.vy > M.MAX_FALL) p.vy = M.MAX_FALL; p.vx *= 0.9;
    moveBox(p, p.vx, p.vy);
    return;
  }
  const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  const wd = waterDepth(p.x, p.y), wasInWater = p.inWater;
  p.inWater = wd > 2; p.swim = wd > M.SWIM_DEPTH + 2;
  if (p.inWater && !wasInWater && p.vy > 1.5) {
    sfx('splash'); burst(PT.SPRAY, 12, p.x, p.y - wd, 1.8, 26, [C.PALE, C.TEAL1, C.WHITE]);
    for (let i = -1; i <= 1; i++) addPart(PT.SPRAY, p.x + i * 4, p.y - wd, i * 0.7, -2.4, 30, C.WHITE);
  }
  // ---- staff strike ----
  if (inp.ps && p.strike === 0 && p.strikeCd === 0 && p.kbT < 0 && p.state !== 'swing') {
    p.strike = M.STRIKE_FRAMES; p.strikeCd = M.STRIKE_FRAMES + M.STRIKE_COOLDOWN; p.strikeHit = [];
    sfx('swing');
  }
  if (p.strike > 0) p.strike--;
  if (inp.pj) p.buffer = M.JUMP_BUFFER; else if (p.buffer > 0) p.buffer--;

  // ---- climbing a vine ----
  if (p.state === 'climb') {
    p.vx = 0; p.vy = 0; p.onGround = false; p.sliding = 0; p.hook = null;
    if (dir) { p.x += dir * M.CLIMB_SIDE; p.face = dir; } else p.x = approach(p.x, p.vineX + 7, 1.5);
    if (inp.up) p.y -= M.CLIMB_SPEED;
    if (inp.down) p.y += M.CLIMB_SPEED;
    if (inp.up || inp.down) p.climbT++;
    if (!vineAt(p.x, p.y - 2) && !vineAt(p.x, p.y - 12)) {
      p.state = 'normal';
      if (inp.up) { p.vy = -2.4; p.jumping = true; }
    } else if (p.buffer > 0) {
      p.state = 'normal'; p.vx = dir * 2.0; p.vy = -M.WALL_JUMP_VY; p.buffer = 0; p.jumping = true; p.coyote = 0; sfx('jump');
    }
    return;
  }
  // ---- grapple swing (real pendulum: gravity + rope constraint) ----
  if (p.state === 'swing') {
    const a = p.anchor;
    if (inp.up) p.rope = Math.max(M.GRAPPLE_MIN_LEN, p.rope - M.GRAPPLE_REEL);
    if (inp.down) p.rope = Math.min(M.GRAPPLE_RANGE, p.rope + M.GRAPPLE_REEL);
    p.vy += M.GRAVITY;
    const rx = p.x - a.x, ry = (p.y - 14) - a.y, d = Math.sqrt(rx * rx + ry * ry) || 1;
    if (dir) { p.vx += ry / d * dir * M.GRAPPLE_SWING_ACCEL; p.vy += -rx / d * dir * M.GRAPPLE_SWING_ACCEL; p.face = dir; }
    const ax = p.x, ay = p.y;
    moveBox(p, p.vx, p.vy);
    const nx = p.x - a.x, ny = (p.y - 14) - a.y, nd = Math.sqrt(nx * nx + ny * ny) || 1;
    if (nd > p.rope) {
      const k = p.rope / nd, cx = a.x + nx * k, cy = a.y + ny * k + 14;
      if (!boxHits(cx, cy, p.w, p.h)) { p.x = cx; p.y = cy; }
      else if (!boxHits(cx, p.y, p.w, p.h)) p.x = cx;
      else if (!boxHits(p.x, cy, p.w, p.h)) p.y = cy;
      const ux = nx / nd, uy = ny / nd, vr = p.vx * ux + p.vy * uy;
      if (vr > 0) { p.vx -= vr * ux; p.vy -= vr * uy; }
    }
    if (p.hitWall) { p.vx = 0; }
    p.onGround = false; p.sliding = 0;
    if (p.hitWall && Math.abs(ax - p.x) + Math.abs(ay - p.y) > 0.5 && (Math.floor(p.animT / 8) !== Math.floor((p.animT - 1) / 8))) addPart(PT.DUST, p.x + p.hitWall * 4, p.y - 10, -p.hitWall * 0.4, -0.2, 10, C.STONE4);
    if (inp.pg || inp.pj || p.kbT >= 0) {
      p.state = 'normal'; p.anchor = null; p.grapCd = M.GRAPPLE_COOLDOWN;
      if (inp.pj && p.kbT < 0) { if (p.vy > -M.GRAPPLE_RELEASE_JUMP) p.vy = -M.GRAPPLE_RELEASE_JUMP; p.jumping = true; }
      p.vx *= M.GRAPPLE_BOOST; p.airJumps = p.dbl ? 1 : 0; p.lastWall = 0;
      sfx('grapple_release');
    }
    return;
  }
  // ---- grapple hook in flight ----
  if (p.hook) {
    const h = p.hook;
    if (h.state === 0) {
      let left = M.GRAPPLE_SPEED;
      while (left > 0 && h.state === 0) {
        const st = Math.min(2, left); left -= st;
        h.x += h.dx * st; h.y += h.dy * st; h.d += st;
        for (let i = 0; i < anchors.length; i++) {
          const a = anchors[i], ex = a.x - h.x, ey = a.y - h.y;
          if (ex * ex + ey * ey <= 49) {
            p.anchor = a; p.state = 'swing'; p.ropeKind = 'grapple';
            p.rope = Math.max(M.GRAPPLE_MIN_LEN, Math.min(M.GRAPPLE_RANGE, Math.hypot(p.x - a.x, (p.y - 14) - a.y)));
            h.x = a.x; h.y = a.y; h.state = 2; p.hook = null;
            sfx('grapple_latch'); addShake(1, 4); burst(PT.SPARK, 6, a.x, a.y, 1.2, 14, [C.TEAL1, C.WHITE]);
            flashLight(a.x, a.y, 22, 2, 6);
            break;
          }
        }
        if (h.state !== 0) break;
        if (solidAt(h.x, h.y) && !h.ghost) { h.state = 1; sfx('grapple_miss'); burst(PT.DEBRIS, 4, h.x, h.y, 1.2, 14, [C.STONE4, C.STONE5]); }
        else if (h.d >= M.GRAPPLE_RANGE) { h.state = 1; }
      }
      if (p.state === 'swing') return;
    } else {
      const ex = (p.x + p.face * 2) - h.x, ey = (p.y - 14) - h.y, d = Math.sqrt(ex * ex + ey * ey);
      if (d < 8) { p.hook = null; }
      else { h.x += ex / d * M.GRAPPLE_SPEED * 1.4; h.y += ey / d * M.GRAPPLE_SPEED * 1.4; }
    }
  }
  if (inp.pg && p.grapple && !p.hook && p.grapCd === 0 && p.kbT < 0) fireHook(p, dir);

  // ---- normal movement ----
  const maxS = M.RUN_SPEED * (p.inWater ? M.WATER_SLOW : 1);
  if (p.kbT >= 0) { p.vx = p.kbDir * kbVel(p.kbT); if (++p.kbT >= FX.KNOCKBACK_FRAMES) p.kbT = -1; }
  else if (p.wallLock > 0) { /* keep the wall-jump momentum */ }
  else if (p.wj && (dir === p.wjDir || dir === 0)) { /* a wall-jump carries its momentum all the way across */ }
  else if (dir !== 0) { p.wj = false; p.vx = approach(p.vx, dir * maxS, p.onGround ? M.GROUND_ACCEL : M.AIR_ACCEL); if (p.strike === 0) p.face = dir; }
  else { p.wj = false; p.vx = approach(p.vx, 0, p.onGround ? M.GROUND_DECEL : M.AIR_DECEL); }
  if (p.onGround) { p.coyote = M.COYOTE; p.airJumps = p.dbl ? 1 : 0; p.lastWall = 0; p.jumping = false; p.wj = false; }
  else if (p.coyote > 0) p.coyote--;
  // wall slide
  p.sliding = 0;
  if (!p.onGround && p.vy > 0 && dir !== 0 && p.wallLock === 0 && boxHits(p.x + dir, p.y - 3, p.w, p.h - 6)) {
    p.sliding = dir; p.wj = false;
    if (p.vy > M.WALL_SLIDE_SPEED) p.vy = M.WALL_SLIDE_SPEED;
    if ((p.animT & 7) === 0) addPart(PT.DUST, p.x + dir * 4, p.y - 6, -dir * 0.3, -0.3, 12, C.STONE4);
  }
  // jumping: ground / coyote, wall-jump, double jump
  if (p.buffer > 0 && p.kbT < 0) {
    if (p.coyote > 0) {
      p.vy = -M.JUMP_VEL * (wd > 10 ? M.WATER_JUMP : 1); p.coyote = 0; p.buffer = 0; p.onGround = false; p.jumping = true;
      sfx('jump'); burst(PT.DUST, 3, p.x, p.y, 0.6, 10, [C.STONE4, C.STONE5]);
    } else if (!p.onGround) {
      const tl = boxHits(p.x - 1, p.y - 3, p.w, p.h - 6), tr = boxHits(p.x + 1, p.y - 3, p.w, p.h - 6);
      let side = 0;
      if (tl && !tr) side = -1; else if (tr && !tl) side = 1; else if (tl && tr) side = dir || p.face;
      if (side !== 0 && side !== p.lastWall) {
        p.vx = -side * M.WALL_JUMP_VX; p.vy = -M.WALL_JUMP_VY; p.wallLock = M.WALL_JUMP_LOCK; p.lastWall = side; p.buffer = 0;
        p.face = -side; p.jumping = false; p.airJumps = p.dbl ? 1 : 0; p.wj = true; p.wjDir = -side;
        sfx('wall_jump'); burst(PT.DUST, 5, p.x + side * 4, p.y - 8, 0.9, 12, [C.STONE4, C.STONE5]);
      } else if (side === 0 && p.airJumps > 0) {
        p.vy = -M.DOUBLE_JUMP_VEL; p.airJumps--; p.buffer = 0; p.jumping = true; p.wj = false;
        sfx('jump', { pitch: 1.4 });
        for (let i = -3; i <= 3; i++) addPart(PT.SPRAY, p.x + i, p.y, i * 0.25, 0.4, 10, i & 1 ? C.WHITE : C.TEAL1);
      }
    }
  }
  if (p.jumping && !inp.jump && p.vy < 0) { p.vy *= M.JUMP_CUT; p.jumping = false; }
  if (p.vy >= 0) p.jumping = false;
  if (inp.down && inp.pj && p.onGround && !boxHits(p.x, p.y + 1, p.w, p.h) && platTop(p.x, p.w, p.y, p.y + 1) >= 0) { p.dropThrough = 10; p.buffer = 0; p.onGround = false; }
  // grab a vine
  if (inp.up && !p.hook && (vineAt(p.x, p.y - 6) || vineAt(p.x, p.y - 16)) && p.kbT < 0) {
    p.state = 'climb'; p.vineX = Math.floor(p.x / TS) * TS; p.vx = 0; p.vy = 0; p.jumping = false; p.climbT = 0;
    return;
  }
  // gravity, or buoyancy in deep water
  const floating = p.swim && !groundAt(p.x, p.y, p.w, p.h, true);
  if (floating) {
    p.vy += M.GRAVITY * 0.5 - (wd - M.SWIM_DEPTH) * 0.04; p.vy *= 0.86;
    if (p.vy > M.SWIM_SINK) p.vy = M.SWIM_SINK; if (p.vy < -1.8) p.vy = -1.8;
  } else { p.vy += M.GRAVITY; if (p.vy > M.MAX_FALL) p.vy = M.MAX_FALL; }
  const wasGround = p.onGround, vyBefore = p.vy;
  moveBox(p, p.vx, p.vy);
  if (wasGround && !p.landed && p.vy >= 0) {                 // stay glued to stairs on the way down
    for (let i = 1; i <= M.STEP_UP; i++) if (groundAt(p.x, p.y + i, p.w, p.h, p.dropThrough > 0)) { p.y += i; p.landed = true; break; }
  }
  if (p.hitWall) p.wj = false;
  p.onGround = p.landed || (p.vy >= 0 && groundAt(p.x, p.y, p.w, p.h, p.dropThrough > 0));
  if (p.onGround) {
    p.vy = 0;
    if (!wasGround && vyBefore > 2.4) {
      sfx('land', { vol: Math.min(1, vyBefore / 4.5) }); burst(PT.DUST, 4, p.x, p.y, 0.7, 12, p.inWater ? [C.PALE, C.TEAL1] : [C.STONE4, C.STONE5]);
    }
    // footsteps
    if (Math.abs(p.vx) > 0.6) {
      p.runPhase += Math.abs(p.vx) * (Math.PI * 2 / 21);
      const step = Math.floor(p.runPhase / Math.PI);
      if (step !== p.lastStep) {
        p.lastStep = step;
        const moss = game.roomObj && (game.roomObj.biome === 'canopy' || game.roomObj.biome === 'court' || game.roomObj.biome === 'tunnel');
        sfx(p.inWater ? 'step_water' : moss ? 'step_moss' : 'step_stone', { vol: 0.7 });
        if (p.inWater) { addPart(PT.SPRAY, p.x, p.y - wd, (vrng() - 0.5) * 0.8, -1.2, 12, C.PALE); addPart(PT.SPRAY, p.x + 2, p.y - wd, (vrng() - 0.5) * 0.8, -0.9, 10, C.TEAL1); }
        else if ((step & 1) === 0) addPart(PT.DUST, p.x - p.face * 3, p.y, -p.face * 0.3, -0.3, 9, C.STONE4);
      }
    }
    // remember safe ground for spike recovery
    const ft = tileAt(Math.floor(p.x / TS), Math.floor((p.y + 1) / TS));
    if (ft !== T.CRUMBLE && ft !== T.SPIKE) { p.safeT++; if (p.safeT > 12) { p.safeX = p.x; p.safeY = p.y; } }
    else p.safeT = 0;
  }
  // spikes
  const st = tileAt(Math.floor(p.x / TS), Math.floor((p.y - 1) / TS));
  if (st === T.SPIKE && p.y - Math.floor((p.y - 1) / TS) * TS >= 11) {
    if (hurtPlayer(p, 1, p.x)) { p.x = p.safeX; p.y = p.safeY; p.vx = 0; p.vy = 0; p.kbT = -1; }
  }
}

function fireHook(p, dir) {
  const inp = game.inp;
  let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
  const hx = p.x + p.face * 2, hy = p.y - 14;
  let best = null, bd = 1e9;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i], ex = a.x - hx, ey = a.y - hy, d = Math.sqrt(ex * ex + ey * ey);
    if (d > MOVE.GRAPPLE_RANGE || d < 6) continue;
    if (dx || dy) {                               // aiming by direction: accept anchors inside a 24 degree cone
      const l = Math.sqrt(dx * dx + dy * dy), dot = (ex * dx + ey * dy) / (d * l);
      if (dot < 0.913) continue;
    } else if (ex * p.face < -10) continue;        // no direction held: prefer what is in front
    if (d < bd) { bd = d; best = a; }
  }
  if (best) { dx = best.x - hx; dy = best.y - hy; }
  else if (!dx && !dy) { dx = p.face; dy = -0.45; }
  const l = Math.sqrt(dx * dx + dy * dy) || 1;
  p.hook = { x: hx, y: hy, dx: dx / l, dy: dy / l, d: 0, state: 0, target: best, ghost: false };
  if (best) {                                           // forgive a shot that only grazes the anchor's own corner
    const d = Math.hypot(best.x - hx, best.y - hy), k = Math.max(0, 1 - 30 / d);
    let clear = true;
    for (let i = 1; i < d * k; i += 2) if (solidAt(hx + dx / l * i, hy + dy / l * i)) { clear = false; break; }
    p.hook.ghost = clear;
  }
  p.face = dx >= 0 ? 1 : -1;
  sfx('grapple_fire'); flashLight(hx, hy, 26, 2, 5);            // muzzle flash lights the pixels around it
  AudioSys.loop('grapple', true);
  burst(PT.SPARK, 4, hx, hy, 1.0, 10, [C.TEAL1, C.WHITE]);
}

function strikeBox(p) {
  const a = p.strike;
  if (a === 0 || a > MOVE.STRIKE_FRAMES - 2 || a <= MOVE.STRIKE_FRAMES - 2 - MOVE.STRIKE_ACTIVE) return null;
  const x0 = p.face > 0 ? p.x - 4 : p.x - MOVE.STRIKE_REACH, x1 = p.face > 0 ? p.x + MOVE.STRIKE_REACH : p.x + 4;
  return { x0, y0: p.y - 24, x1, y1: p.y + 3 };          // the low end of the swing reaches the floor ahead
}
function hurtPlayer(p, dmg, fromX) {
  if (p.invuln > 0 || p.state === 'dead' || game.mode === 'attract') return false;   // the attract demo never dies
  p.hp -= dmg; p.invuln = FX.INVULN_FRAMES; p.flash = FX.FLASH_FRAMES;
  p.kbDir = p.x < fromX ? -1 : 1; p.kbT = 0; p.vy = -1.6; p.state = 'normal'; p.hook = null; p.anchor = null; p.jumping = false; p.wj = false;
  game.freeze = FX.HIT_FREEZE; addShake(FX.SHAKE_PX, FX.SHAKE_FRAMES);
  burst(PT.DEBRIS, 9, p.x, p.y - 10, 1.7, 22, [C.RED, C.ORANGE, C.WHITE]);
  sfx('hurt');
  if (p.hp <= 0) {
    p.hp = 0; p.state = 'dead'; p.deadT = 0; game.gameOver = true;
    addShake(FX.BIG_SHAKE_PX, FX.BIG_SHAKE_FRAMES);
    burst(PT.DEBRIS, 18, p.x, p.y - 10, 2.4, 40, [C.RED, C.ORANGE, C.BARK3, C.JUNG3]);
    sfx('death');
  }
  return true;
}

// ---- drawing ---------------------------------------------------------------------
const PB = 56, PFX = 28, PFY = 50;                 // scratch buffer, feet at (28, 50)
const pbuf = new Uint8Array(PB * PB), pout = new Uint8Array(PB * PB);
function ps(x, y, c) { x = Math.round(x) + PFX; y = Math.round(y) + PFY; if (x >= 0 && y >= 0 && x < PB && y < PB) pbuf[y * PB + x] = c; }
function pline(x0, y0, x1, y1, c) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
  for (let i = 0; i < 90; i++) {
    ps(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
}
function pthick(x0, y0, x1, y1, c) { pline(x0, y0, x1, y1, c); pline(x0 + 1, y0, x1 + 1, y1, c); }
function ik2(hx, hy, fx, fy, l1, l2, bend) {
  let dx = fx - hx, dy = fy - hy, d = Math.sqrt(dx * dx + dy * dy) || 0.001;
  const md = l1 + l2 - 0.05;
  if (d > md) { fx = hx + dx / d * md; fy = hy + dy / d * md; dx = fx - hx; dy = fy - hy; d = md; }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  return [hx + dx / d * a - dy / d * h * bend, hy + dy / d * a + dx / d * h * bend, fx, fy];
}
function drawLeg(hx, hy, fx, fy, bend, dark) {
  const k = ik2(hx, hy, fx, fy, 5, 5, bend);
  const c1 = dark ? C.STONE0 : C.STONE1, c2 = dark ? C.STONE1 : C.STONE2, cb = dark ? C.BARK0 : C.BARK1;
  pthick(hx, hy, k[0], k[1], c1); pthick(k[0], k[1], k[2], k[3] - 1, c2);
  ps(k[2], k[3] - 1, cb); ps(k[2] + 1, k[3] - 1, cb); ps(k[2] + 2, k[3] - 1, dark ? C.BARK0 : C.BARK2); ps(k[2], k[3] - 2, cb);
}
const HEAD_ROWS = ['.hhhhh..', 'hhhhhhh.', 'Hhhhhsss', 'hhhsssss', 'hhsssess', '.hsssss.', '..ssss..'];
function drawHead(x, y) {
  for (let j = 0; j < 7; j++) for (let i = 0; i < 8; i++) {
    const ch = HEAD_ROWS[j][i];
    if (ch === '.') continue;
    ps(x + i, y + j, ch === 'h' ? C.BARK0 : ch === 'H' ? C.BARK1 : ch === 's' ? (j === 3 && i > 4 ? C.BARK4 : j === 6 ? C.BARK2 : C.BARK3) : C.INK);
  }
}
function pFlush(sx, sy, flip, white) {
  for (let y = 1; y < PB - 1; y++) for (let x = 1; x < PB - 1; x++) {
    const i = y * PB + x;
    pout[i] = (pbuf[i] === 255 && (pbuf[i - 1] !== 255 || pbuf[i + 1] !== 255 || pbuf[i - PB] !== 255 || pbuf[i + PB] !== 255)) ? 1 : 0;
  }
  for (let y = 0; y < PB; y++) {
    const py = sy + y - PFY;
    if (py < 0 || py >= H) continue;
    for (let x = 0; x < PB; x++) {
      const v = pbuf[y * PB + x], o = pout[y * PB + x];
      if (v === 255 && !o) continue;
      const px_ = sx + (flip ? PFX - 1 - x : x - PFX);
      if (px_ < 0 || px_ >= W) continue;
      px(px_, py, white ? C.FLASH : o ? C.INK : v);
    }
  }
}
function drawPlayer(p, cam, t) {
  if (p.invuln > 0 && p.state !== 'dead' && (Math.floor(p.animT / 3) & 1)) return;      // blink while invulnerable
  const cx = Math.round(cam.x), cy = Math.round(cam.y), sx = Math.round(p.x) - cx, sy = Math.round(p.y) - cy;
  // grapple rope / hook (drawn under the body)
  if (p.hook) {
    const hx = Math.round(p.hook.x) - cx, hy = Math.round(p.hook.y) - cy;
    line(sx + p.face * 2, sy - 14, hx, hy, C.TEAL1);
    for (let i = 1; i < 8; i++) { const k = i / 8; px(Math.round(sx + p.face * 2 + (hx - sx - p.face * 2) * k), Math.round(sy - 14 + (hy - sy + 14) * k), C.WHITE); }
    px(hx, hy, C.WHITE); px(hx - 1, hy, C.STONE5); px(hx + 1, hy, C.STONE5); px(hx, hy - 1, C.STONE5);
  }
  if (p.state === 'swing' && p.anchor) {
    const hx = Math.round(p.anchor.x) - cx, hy = Math.round(p.anchor.y) - cy, ox = sx + p.face * 2, oy = sy - 15;
    const n = Math.max(2, Math.round(Math.hypot(hx - ox, hy - oy) / 3));
    for (let i = 0; i <= n; i++) { const k = i / n; px(Math.round(ox + (hx - ox) * k), Math.round(oy + (hy - oy) * k), (i % 3 === 0) ? C.WHITE : C.TEAL1); }
  }
  pbuf.fill(255);
  const f = p.face, run = Math.abs(p.vx) > 0.5 && p.onGround, ph = p.runPhase;
  let bob = 0, lean = 0;
  if (run) { bob = Math.abs(Math.sin(ph)) > 0.7 ? 1 : 0; lean = 1; }
  else if (p.onGround && p.state === 'normal') bob = Math.sin(t * 2.2) > 0.75 ? 1 : 0;
  // feet targets (relative, facing right)
  let nf = [2, 0], ff = [-2, 0];
  if (p.state === 'climb') {
    const s = Math.sin(p.climbT * 0.5) * 2;
    nf = [2, -2 + s]; ff = [-1, -2 - s];
  } else if (p.state === 'swing') {
    const tx = Math.max(-4, Math.min(4, -p.vx * 1.6)), ty = Math.max(-4, Math.min(3, -p.vy * 1.2));
    nf = [2 + tx, -2 + ty]; ff = [-2 + tx, -1 + ty];
  } else if (!p.onGround) {
    if (p.sliding) { nf = [4, -2]; ff = [3, -6]; }
    else if (p.vy < 0) { nf = [3, -3]; ff = [-2, -1]; }
    else { nf = [3, -1]; ff = [-3, -2]; }
  } else if (run) {
    nf = [Math.cos(ph) * 4.6, -Math.max(0, -Math.sin(ph)) * 3.6];
    ff = [Math.cos(ph + Math.PI) * 4.6, -Math.max(0, -Math.sin(ph + Math.PI)) * 3.6];
  } else if (p.strike > 0) { nf = [4, 0]; ff = [-4, 0]; }
  const hx = -1, hy = -9 + bob;
  // cloak (verlet, world space -> scratch)
  const cl = p.cloak[0];
  const clx = i => (cl.x[i] - p.x) * f, cly = i => cl.y[i] - p.y;
  for (let i = 1; i < cl.n; i++) { pthick(clx(i - 1), cly(i - 1) + 1, clx(i), cly(i) + 1, i === cl.n - 1 ? C.JUNG1 : C.JUNG2); }
  for (let i = 1; i < cl.n; i++) pline(clx(i - 1), cly(i - 1), clx(i), cly(i), C.JUNG3);
  ps(-4, -16 + bob, C.JUNG2); ps(-4, -15 + bob, C.JUNG2);
  drawLeg(hx, hy, ff[0], ff[1], 1, true);
  // staff carried on the back when not in the hands
  const striking = p.strike > 0, holding = !striking && p.state !== 'climb' && p.state !== 'swing';
  if (!holding && !striking) { pline(-4, -7 + bob, 3, -21 + bob, C.BARK3); ps(3, -21 + bob, C.BARK4); ps(-4, -7 + bob, C.BARK2); }
  // torso
  for (let y = -17; y <= -10; y++) for (let x = -3; x <= 2; x++) {
    let c = C.JUNG2;
    if (y === -17 || x === 2) c = C.JUNG3; else if (x === -3) c = C.JUNG1;
    if (y === -10) c = C.BARK2;
    ps(x + lean, y + bob, c);
  }
  ps(1 + lean, -10 + bob, C.YELLOW);
  pline(2 + lean, -16 + bob, -3 + lean, -11 + bob, C.BARK3);                     // satchel strap
  for (let y = -11; y <= -8; y++) for (let x = -6; x <= -3; x++) ps(x, y + bob, y === -11 ? C.BARK3 : C.BARK2);
  ps(-4, -9 + bob, C.YELLOW);
  drawLeg(hx, hy, nf[0], nf[1], 1, false);
  // scarf tails (verlet)
  for (let k = 0; k < 2; k++) {
    const ch = p.scarf[k];
    for (let i = 1; i < ch.n; i++) {
      const x0 = (ch.x[i - 1] - p.x) * f, y0 = ch.y[i - 1] - p.y, x1 = (ch.x[i] - p.x) * f, y1 = ch.y[i] - p.y;
      pline(x0, y0, x1, y1, C.RED); pline(x0, y0 + 1, x1, y1 + 1, i >= ch.n - 2 ? C.ORANGE : C.RED);
    }
  }
  drawHead(-3 + lean, -25 + bob);
  for (let x = -3; x <= 3; x++) ps(x + lean, -18 + bob, x >= 1 ? C.ORANGE : C.RED);            // scarf wrap
  // front arm + staff
  let hand = [3, -10 + bob], tip = null;
  if (striking) {
    const a = p.strike, s = MOVE.STRIKE_FRAMES - a;            // 0..13
    if (s < 3) { hand = [-1, -15 + bob]; tip = [-7, -23 + bob]; }
    else if (s < 5) { hand = [3, -16 + bob]; tip = [8, -25 + bob]; }
    else if (s < 7) { hand = [5, -14 + bob]; tip = [15, -17 + bob]; }
    else if (s < 9) { hand = [5, -12 + bob]; tip = [15, -9 + bob]; }
    else if (s < 11) { hand = [5, -10 + bob]; tip = [12, -2 + bob]; }
    else { hand = [4, -10 + bob]; tip = [10, -3 + bob]; }
    if (s >= 4 && s <= 10) {                                    // swoosh
      for (let i = 0; i < 7; i++) { const an = (-1.2 + i * 0.33) + (s - 5) * 0.12; ps(6 + Math.cos(an) * 11, -12 + bob + Math.sin(an) * 11, i % 2 ? C.WHITE : C.PALE); }
    }
  } else if (holding) {
    if (run) { hand = [3, -11 + bob]; tip = [6, -19 + bob]; pline(1, -4 + bob, hand[0], hand[1], C.BARK2); }
    else if (!p.onGround) { hand = [3, -14 + bob]; tip = [6, -24 + bob]; pline(0, -6 + bob, hand[0], hand[1], C.BARK2); }
    else { hand = [4, -11 + bob]; tip = [4, -21 + bob]; pline(4, -1, hand[0], hand[1], C.BARK2); }
  } else if (p.state === 'swing') { hand = [3, -16 + bob]; }
  else if (p.state === 'climb') { const s = Math.sin(p.climbT * 0.5); hand = [3, -16 + bob + s]; }
  pthick(1 + lean, -15 + bob, hand[0], hand[1], C.JUNG3);
  ps(hand[0], hand[1], C.BARK3); ps(hand[0] + 1, hand[1], C.BARK4);
  if (tip) { pline(hand[0], hand[1], tip[0], tip[1], C.BARK3); ps(tip[0], tip[1], C.BARK4); }
  pFlush(sx, sy, f < 0, p.flash > 0);
}
function updatePlayerChains(p) {
  const g = 0.05 + Math.abs(p.vx) * 0.012, wind = (gustAt(p.x, game.t) * 0.06 + 0.012) * (p.face > 0 ? -1 : 1);
  const fy = p.onGround ? p.y : undefined;
  p.scarf[0].step(p.x - p.face * 3, p.y - 18, wind * 1.2, g * 0.55, 0.9, fy);
  p.scarf[1].step(p.x - p.face * 3, p.y - 17, wind * 1.6, g * 0.75, 0.88, fy);
  p.cloak[0].step(p.x - p.face * 3, p.y - 16, wind * 0.8, g * 1.2, 0.86, fy);
}
