// ============================================================================
// LEVEL CHECKS — every declared section (gap, ledge, shaft, climb) and every
// spawn is verified against the movement constants at load. Nothing ships that
// the explorer cannot physically do: jumps use the real jump parabola sampled
// against the real collision grid, wall-jumps use the real hop gain per shaft
// width, grapple swings use the real rope range plus pendulum arcs, vines
// connect their real spans. One console line per item; failures are counted.
// ============================================================================
function runLevelChecks() {
  const t0 = (typeof performance !== 'undefined') ? performance.now() : Date.now();
  const lines = []; let fails = 0;
  const marks = {}, nowMs = () => (typeof performance !== 'undefined') ? performance.now() : Date.now();
  const mark = k => { marks[k] = Math.round(nowMs() - t0); };
  const log = (ok, s) => { lines.push((ok ? 'ok   ' : 'FAIL ') + s); if (!ok) fails++; console.log('[check] ' + (ok ? 'ok   ' : 'FAIL ') + s); };

  // ---- envelope derived from the movement constants -------------------------
  const g = MOVE.GRAVITY, v = MOVE.JUMP_VEL, vd = MOVE.DOUBLE_JUMP_VEL, PW = MOVE.PLAYER_W, PH = MOVE.PLAYER_H;
  const rise = (v0, n) => { let s = 0; for (let k = 1; k <= n; k++) s += v0 - g * k; return s; };   // exact fixed-step sum
  const nA = Math.floor(v / g), nD = Math.floor(vd / g);
  const jumpH = rise(v, nA), djH = rise(vd, nD), airT = 2 * nA;
  const runReach = MOVE.RUN_SPEED * MOVE.COYOTE + PW;         // coyote frames + half the box on each side
  const wallGain = w => rise(MOVE.WALL_JUMP_VY, Math.ceil((w * TS - PW) / MOVE.WALL_JUMP_VX));
  const wallRise = rise(MOVE.WALL_JUMP_VY, Math.floor(MOVE.WALL_JUMP_VY / g));
  const ENV = {
    jumpHeight: jumpH, jumpTime: airT, doubleHeight: jumpH + djH,
    maxGap: MOVE.RUN_SPEED * airT + runReach - 3,
    maxGapDouble: MOVE.RUN_SPEED * (v / g + vd / g + Math.sqrt(2 * (jumpH + djH) / g)) + runReach - 3,
    maxRise: jumpH - 3, maxRiseDouble: jumpH + djH - 3, wallRise: wallRise,
    wallGain3: wallGain(3), wallGain4: wallGain(4), grappleRange: MOVE.GRAPPLE_RANGE,
  };
  console.log('[check] envelope: jump ' + jumpH.toFixed(1) + 'px in ' + airT.toFixed(1) + 'f, gap ' + ENV.maxGap.toFixed(1) + 'px, '
    + 'double ' + ENV.doubleHeight.toFixed(1) + 'px / gap ' + ENV.maxGapDouble.toFixed(1) + 'px, wall-hop gain '
    + ENV.wallGain3.toFixed(1) + '/' + ENV.wallGain4.toFixed(1) + 'px (3/4 tiles), grapple ' + ENV.grappleRange + 'px');

  // ---- per-pixel solidity bitmap (1 solid, 2 gate, 3 breakable) ----------------
  let forceOpen = false, brkOpen = false;
  const sol = new Uint8Array(WORLD_W * WORLD_H);
  for (let ty = 0; ty < GH; ty++) for (let tx = 0; tx < GW; tx++) {
    const t = tmap[ty * GW + tx];
    let code = 1;
    if (t === T.EMPTY || t === T.VINE || t === T.ROOT || t === T.WATER || t === T.PLAT) code = 0;
    else if (t === T.GATE) code = 2;
    else if (t === T.BREAK) code = 3;
    if (t === T.STAIR_L || t === T.STAIR_R || t === T.SPIKE) {
      for (let ly = 0; ly < TS; ly++) for (let lx = 0; lx < TS; lx++) {
        let s = 0;
        if (t === T.SPIKE) s = ly >= 10 ? 1 : 0;
        else { const k = t === T.STAIR_R ? Math.floor(lx / 5) : 2 - Math.floor(lx / 5); s = ly >= TS - (k + 1) * 5 ? 1 : 0; }
        sol[(ty * TS + ly) * WORLD_W + tx * TS + lx] = s;
      }
      continue;
    }
    if (code) for (let ly = 0; ly < TS; ly++) { const row = (ty * TS + ly) * WORLD_W + tx * TS; for (let lx = 0; lx < TS; lx++) sol[row + lx] = code; }
  }
  // run[x,y] = free pixels stacked upward ending at y (gates / breakables count as free here and
  // are handled exactly through the small list of special rectangles)
  const run = new Uint8Array(WORLD_W * WORLD_H), special = [];
  for (let y = WORLD_H - 2; y >= 0; y--) {
    const row = y * WORLD_W, below = row + WORLD_W;
    for (let x = 0; x < WORLD_W; x++) {
      const s = sol[row + x];
      run[row + x] = (s === 0 || s === 2 || s === 3) ? Math.min(255, run[below + x] + 1) : 0;
    }
  }
  // tile-level integral image: "is there any wall near this cell?" in O(1)
  const solidSum = new Uint16Array((GW + 1) * (GH + 1)), SW = GW + 1;
  for (let ty = 0; ty < GH; ty++) {
    let acc = 0;
    for (let tx = 0; tx < GW; tx++) {
      const t = tmap[ty * GW + tx];
      if (t !== T.EMPTY && t !== T.VINE && t !== T.ROOT && t !== T.WATER && t !== T.PLAT && t !== T.GATE && t !== T.BREAK && t !== T.SPIKE && t !== T.STAIR_L && t !== T.STAIR_R) acc++;
      solidSum[(ty + 1) * SW + tx + 1] = solidSum[ty * SW + tx + 1] + acc;
    }
  }
  const specSum = new Uint16Array((GW + 1) * (GH + 1));
  for (let ty = 0; ty < GH; ty++) {
    let acc = 0;
    for (let tx = 0; tx < GW; tx++) {
      const t = tmap[ty * GW + tx];
      if (t === T.GATE || t === T.BREAK) acc++;
      specSum[(ty + 1) * SW + tx + 1] = specSum[ty * SW + tx + 1] + acc;
    }
  }
  function anySpecial(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(GW - 1, x1); y1 = Math.min(GH - 1, y1);
    if (x0 > x1 || y0 > y1) return false;
    return specSum[(y1 + 1) * SW + x1 + 1] - specSum[y0 * SW + x1 + 1] - specSum[(y1 + 1) * SW + x0] + specSum[y0 * SW + x0] > 0;
  }
  function anySolid(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(GW - 1, x1); y1 = Math.min(GH - 1, y1);
    if (x0 > x1 || y0 > y1) return false;
    return solidSum[(y1 + 1) * SW + x1 + 1] - solidSum[y0 * SW + x1 + 1] - solidSum[(y1 + 1) * SW + x0] + solidSum[y0 * SW + x0] > 0;
  }
  for (const gt of gates) special.push({ x0: gt.x0, y0: gt.y0, x1: gt.x0 + gt.w - 1, y1: gt.y0 + gt.h - 1, kind: 2, ref: gt.idx });
  for (let ty = 0; ty < GH; ty++) for (let tx = 0; tx < GW; tx++) if (tmap[ty * GW + tx] === T.BREAK)
    special.push({ x0: tx * TS, y0: ty * TS, x1: tx * TS + TS - 1, y1: ty * TS + TS - 1, kind: 3, ref: 0 });
  function setGatePixels(gt, open) {
    for (const idx of gt.tiles) {
      const tx = idx % GW, ty = (idx / GW) | 0;
      for (let ly = 0; ly < TS; ly++) { const row = (ty * TS + ly) * WORLD_W + tx * TS; for (let lx = 0; lx < TS; lx++) sol[row + lx] = open ? 0 : 2; }
    }
  }
  function hitsPt(x, y) {
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return true;
    const s = sol[(y | 0) * WORLD_W + (x | 0)];
    return s === 1 || (s === 2 && !forceOpen) || (s === 3 && !brkOpen);
  }
  function hits(x, y) {
    const x0 = Math.floor(x - PW / 2 + EPS), x1 = Math.ceil(x + PW / 2 - EPS) - 1;
    const y0 = Math.floor(y - PH + EPS), y1 = Math.ceil(y - EPS) - 1;
    let slow = false;
    if (anySpecial(Math.floor(x0 / TS), Math.floor(y0 / TS), Math.floor(x1 / TS), Math.floor(y1 / TS))) for (let i = 0; i < special.length; i++) {
      const r = special[i];
      if (x1 < r.x0 || x0 > r.x1 || y1 < r.y0 || y0 > r.y1) continue;
      if (r.kind === 2 ? !(forceOpen || gates[r.ref].open) : !brkOpen) { slow = true; break; }
    }
    if (!slow) {
      if (x0 < 0 || y0 < 0 || x1 >= WORLD_W || y1 >= WORLD_H) return true;
      const need = y1 - y0 + 1, row = y0 * WORLD_W;   // run at the top row counts free pixels down to the feet
      for (let xx = x0; xx <= x1; xx++) if (run[row + xx] < need) return true;
      return false;
    }
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) if (hitsPt(xx, yy)) return true;
    return false;
  }
  function los(x0, y0, x1, y1) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2);
    for (let i = 1; i < n; i++) { const t = i / n; if (hitsPt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false; }
    return true;
  }
  const isStair = t => t === T.STAIR_L || t === T.STAIR_R;
  function solidT(tx, ty) {
    const t = tileAt(tx, ty);
    if (t === T.EMPTY || t === T.VINE || t === T.ROOT || t === T.WATER || t === T.PLAT || isStair(t) || t === T.SPIKE) return false;
    if (t === T.GATE) return !(forceOpen || gates[gmap[ty * GW + tx]].open);
    if (t === T.BREAK) return !brkOpen;
    return true;
  }
  const cx = tx => tx * TS + 7;
  const stand = new Int16Array(GW * GH);
  let standKey = '';
  function buildStand() {
    const key = (forceOpen ? 1 : 0) + (brkOpen ? 2 : 0) + gates.map(gt => gt.open ? 1 : 0).join('');
    if (key === standKey) return;
    standKey = key;
    for (let ty = 0; ty < GH; ty++) for (let tx = 0; tx < GW; tx++) {
      let fy = -1;
      const t = tileAt(tx, ty), b = tileAt(tx, ty + 1);
      if (t === T.ROCK || ((t === T.EMPTY || t === T.VINE || t === T.ROOT || t === T.WATER) && (b === T.EMPTY || b === T.VINE || b === T.ROOT || b === T.WATER || b === T.SPIKE))) { stand[ty * GW + tx] = -1; continue; }
      if (isStair(t)) fy = -1;                        // stairs are walked over, never stood inside
      else if (isStair(b) || b === T.PLAT || solidT(tx, ty + 1)) fy = (ty + 1) * TS;   // a step run carries you to its tile top
      stand[ty * GW + tx] = (fy >= 0 && !solidT(tx, ty) && !solidT(tx, ty - 1) && !hits(cx(tx), fy)) ? fy : -1;
    }
  }

  // ---- movement edges ----------------------------------------------------------
  const memo = new Map();
  function canJump(a, b, dbl) {               // a, b: tile indices of stand cells
    const key = (a * 65536 + b) * 8 + (dbl ? 1 : 0) + (forceOpen ? 2 : 0) + (brkOpen ? 4 : 0);
    let r = memo.get(key);
    if (r !== undefined) return r;
    const ax = cx(a % GW), ay = stand[a], bx = cx(b % GW), by = stand[b];
    const rise = ay - by;
    r = false;
    if (rise <= (dbl ? ENV.maxRiseDouble : ENV.maxRise)) {
      const t = !dbl ? (v + Math.sqrt(v * v - 2 * g * Math.max(0, rise))) / g
        : nA + nD + Math.sqrt(2 * Math.max(0, jumpH + djH - rise) / g);
      if (Math.abs(bx - ax) <= MOVE.RUN_SPEED * t + runReach - 3) {
        const dir = bx > ax ? 1 : -1, dx = Math.abs(bx - ax);
        const total = Math.min(Math.max(8, Math.ceil(dx / MOVE.RUN_SPEED) + 4), t), t1 = v / g;
        r = true;
        for (let i = 1; i <= 6 && r; i++) {
          const tt = total * i / 6, x = ax + dir * Math.min(dx, MOVE.RUN_SPEED * tt);
          const y = !dbl ? ay - (v * tt - 0.5 * g * tt * tt)
            : tt <= t1 ? ay - (v * tt - 0.5 * g * tt * tt) : ay - jumpH - (vd * (tt - t1) - 0.5 * g * (tt - t1) * (tt - t1));
          if (hits(x, y)) r = false;
        }
        if (!r) {
          // rise beside the obstacle first, cross near the apex, then drop onto the ledge
          const h = (dbl ? jumpH + djH : jumpH) - 2;
          if (rise <= h && dx <= MOVE.RUN_SPEED * 2 * Math.sqrt(2 * (h - rise) / g)) {
            r = true;
            for (let y = ay - 4; y > ay - h && r; y -= 4) if (hits(ax, y)) r = false;
            for (let d = 4; d < dx && r; d += 4) if (hits(ax + dir * d, ay - h)) r = false;
            if (r && hits(bx, ay - h)) r = false;
            for (let y = ay - h; y < by && r; y += 4) if (hits(bx, y)) r = false;
          }
        }
      }
    }
    memo.set(key, r);
    return r;
  }
  const dropMemo = new Map();
  function canDrop(ax, ay, bx, by) {
    if (by < ay - 1 || Math.abs(bx - ax) > 2 * TS + 8) return false;
    const dk = (ax * 65536 + bx) * 8 + (forceOpen ? 2 : 0) + (brkOpen ? 4 : 0);
    let dr = dropMemo.get(dk);
    if (dr !== undefined) return dr;
    dr = canDropRaw(ax, ay, bx, by); dropMemo.set(dk, dr); return dr;
  }
  function canDropRaw(ax, ay, bx, by) {
    const n = Math.max(1, Math.ceil(Math.abs(bx - ax) / 4));
    for (let i = 1; i <= n; i++) if (hits(ax + (bx - ax) * i / n, ay)) return false;
    for (let y = ay; y <= by; y += 3) if (hits(bx, y)) return false;
    return true;
  }
  function wallSolid(col, y) {
    const r0 = Math.floor((y - PH) / TS), r1 = Math.floor((y - 1) / TS);
    for (let r = r0; r <= r1; r++) if (solidT(col, r)) return true;
    return false;
  }
  const climbMemo = new Map();
  function arcTo(ax, ay, bx, by, dbl) {         // can a jump from (ax,ay) reach the point (bx,by) above it?
    const rise = ay - by, dir = bx > ax ? 1 : -1, dx = Math.abs(bx - ax);
    if (rise < 0 || rise > (dbl ? ENV.maxRiseDouble : ENV.maxRise)) return false;
    const tLand = !dbl ? (v + Math.sqrt(v * v - 2 * g * rise)) / g
      : nA + nD + Math.sqrt(2 * Math.max(0, jumpH + djH - rise) / g);
    const need = dx / MOVE.RUN_SPEED;
    if (need > tLand) return false;
    const t1 = v / g;
    for (let i = 1; i <= 7; i++) {
      const tt = tLand * i / 7, x = ax + dir * Math.min(dx, MOVE.RUN_SPEED * tt);
      const y = !dbl ? ay - (v * tt - 0.5 * g * tt * tt)
        : tt <= t1 ? ay - (v * tt - 0.5 * g * tt * tt) : ay - jumpH - (vd * (tt - t1) - 0.5 * g * (tt - t1) * (tt - t1));
      if (hits(x, y)) return false;
    }
    return true;
  }
  function wallClimbFrom(tx, ay, dbl) {         // every wall contact a jump can reach from this cell, then each hop of the wall-jump chain
    const mk = (tx * 65536 + ay) * 8 + (dbl ? 1 : 0) + (forceOpen ? 2 : 0) + (brkOpen ? 4 : 0);
    let res = climbMemo.get(mk);
    if (res) return res;
    res = [];
    const ax = cx(tx), maxUp = dbl ? ENV.maxRiseDouble : ENV.maxRise, seen = new Set(), seenX = new Set();
    for (let c = tx - 7; c <= tx + 7; c++) {
      for (let y = ay - 3; y >= ay - maxUp; y -= 6) {
        for (let side = -1; side <= 1; side += 2) {
          const wc = c + side;
          if (!wallSolid(wc, y) || hits(cx(c), y)) continue;
          const k = (c * 4096 + y) * 2 + (side > 0 ? 1 : 0);
          if (seen.has(k) || !arcTo(ax, ay, cx(c), y, dbl)) continue;
          seen.add(k);
          for (let w = 2; w <= 4; w++) {
            const oc = c - side * w, cB = c - side * (w - 1);
            if (!wallSolid(oc, y) || hits(cx(cB), y)) continue;
            let col = c, yy = y, s = side;
            const chain = [[cx(col), yy, -s]];
            for (let hop = 0; hop < 48; hop++) {
              const ny = yy - wallGain(w), ncol = s === side ? cB : c, nside = -s;
              if (hits(cx(ncol), ny)) break;
              const arrived = wallSolid(ncol + nside, ny);
              yy = ny; col = ncol; s = nside;
              chain.push([cx(col), yy, -s]);
              if (!arrived) break;
            }
            // the low contacts are reachable by plain jumps; keep the first and the top of the chain
            const keep = chain.length > 5 ? [chain[0]].concat(chain.slice(-4)) : chain;
            for (const ex of keep) {
              const xk = Math.round(ex[0]) * 8192 + Math.round(ex[1] / 3) * 2 + (ex[2] > 0 ? 1 : 0);
              if (seenX.has(xk)) continue;
              seenX.add(xk); res.push(ex);
            }
            break;
          }
        }
      }
    }
    climbMemo.set(mk, res);
    return res;
  }
  const arcMemo = new Map();
  function wallArc(ex, ey, away, bx, by) {
    const rise = ey - by;
    if (rise > wallRise + MOVE.LEDGE_NUDGE - 3) return false;
    const key = ((Math.round(ex) * 4096 + Math.round(ey)) * 65536 + Math.round(bx) * 2 + Math.round(by)) * 8 + (away > 0 ? 1 : 0) + (forceOpen ? 2 : 0) + (brkOpen ? 4 : 0);
    let r = arcMemo.get(key);
    if (r !== undefined) return r;
    r = wallArcRaw(ex, ey, away, bx, by); arcMemo.set(key, r); return r;
  }
  function wallArcRaw(ex, ey, away, bx, by) {
    const rise = ey - by;
    const t = (MOVE.WALL_JUMP_VY + Math.sqrt(Math.max(0, MOVE.WALL_JUMP_VY * MOVE.WALL_JUMP_VY - 2 * g * Math.max(0, rise)))) / g;
    const dx = Math.abs(bx - ex);
    for (let i = 1; i <= 6; i++) {
      const tt = t * i / 6;
      const x = ex + away * Math.min(dx, MOVE.WALL_JUMP_VX * Math.min(tt, MOVE.WALL_JUMP_LOCK) + MOVE.RUN_SPEED * Math.max(0, tt - MOVE.WALL_JUMP_LOCK));
      if (hits(x, ey - (MOVE.WALL_JUMP_VY * tt - 0.5 * g * tt * tt))) return false;
    }
    return true;
  }
  // grapple: hang points around every anchor
  const hang = [];
  anchors.forEach((a, ai) => {
    for (let ri = 0; ri < 3; ri++) for (let ti = 0; ti < 7; ti++) {
      const r = [30, 60, 95][ri], th = [-75, -50, -25, 0, 25, 50, 75][ti];
      const x = a.x + r * Math.sin(th * Math.PI / 180), y = a.y + r * Math.cos(th * Math.PI / 180);
      if (hits(x, y + 14) || !los(a.x, a.y, x, y)) continue;
      hang.push({ ai, x, y, ri, ti });
    }
  });
  function arcAround(a, x1, y1, x2, y2) {
    if (y1 < a.y - 4 || y2 < a.y - 4) return false;
    const th1 = Math.atan2(x1 - a.x, y1 - a.y), th2 = Math.atan2(x2 - a.x, y2 - a.y);
    const r1 = Math.hypot(x1 - a.x, y1 - a.y), r2 = Math.hypot(x2 - a.x, y2 - a.y);
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, th = th1 + (th2 - th1) * t, r = r1 + (r2 - r1) * t;
      const x = a.x + r * Math.sin(th), y = a.y + r * Math.cos(th);
      if (hits(x, y + 14)) return false;
    }
    return true;
  }

  function flood(starts, ab, reach, bx) {
    const q = []; let qi = 0;
    const inb = (tx, ty) => !bx || (tx >= bx[0] && tx <= bx[2] && ty >= bx[1] && ty <= bx[3]);
    const push = i => { if (!reach[i] && stand[i] >= 0 && inb(i % GW, (i / GW) | 0)) { reach[i] = 1; q.push(i); } };
    for (const s of starts) push(s);
    const hSeen = new Uint8Array(hang.length), hq = [];
    while (qi < q.length) {
      const i = q[qi++], tx = i % GW, ty = (i / GW) | 0, ay = stand[i], ax = cx(tx);
      // walk
      for (let d = -1; d <= 1; d += 2) for (let dyy = -1; dyy <= 1; dyy++) {
        const nx = tx + d, ny = ty + dyy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const ni = ny * GW + nx; if (stand[ni] < 0) continue;
        if (Math.abs(stand[ni] - ay) <= 6 && !hits((ax + cx(nx)) / 2, Math.min(ay, stand[ni]))) push(ni);
      }
      // drop off a ledge
      for (let d = -1; d <= 1; d += 2) for (let k = 1; k <= 2; k++) {
        const nx = tx + d * k; if (nx < 0 || nx >= GW) continue;
        for (let ny = ty; ny < Math.min(GH, ty + 22); ny++) {
          const ni = ny * GW + nx; if (stand[ni] < 0) continue;
          if (canDrop(ax, ay, cx(nx), stand[ni])) push(ni);
          break;
        }
      }
      // jump / double jump
      const mx = ab.dbl ? 8 : 5;
      for (let dx = -mx; dx <= mx; dx++) for (let dy = (ab.dbl ? -5 : -4); dy <= 12; dy++) {
        if (Math.abs(dx) <= 1 && dy >= -1 && dy <= 1) continue;
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const ni = ny * GW + nx; if (stand[ni] < 0) continue;
        if (canJump(i, ni, false) || (ab.dbl && canJump(i, ni, true))) push(ni);
      }
      // wall-jump shafts
      if (ab.wj && anySolid(tx - 8, ty - 5, tx + 8, ty)) for (const ex of wallClimbFrom(tx, ay, ab.dbl)) {
        const etx = Math.floor(ex[0] / TS), ety = Math.floor((ex[1] - 1) / TS);
        for (let dx = -4; dx <= 4; dx++) for (let dy = -3; dy <= 3; dy++) {
          const nx = etx + dx, ny = ety + dy;
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
          const ni = ny * GW + nx; if (stand[ni] < 0) continue;
          const ddx = (cx(nx) - ex[0]) * ex[2];
          if (ddx < -1 || ddx > 5 * TS) continue;
          if (wallArc(ex[0], ex[1], ex[2], cx(nx), stand[ni])) push(ni);
        }
      }
      // vines
      for (const vn of vines) {
        const vx = vn.x + 7;
        if (Math.abs(ax - vx) > 18 || ay < vn.y0 - 4 || ay > vn.y1 + 16) continue;
        const vtx = Math.floor(vx / TS);
        for (let nx = vtx - 2; nx <= vtx + 2; nx++) for (let ny = Math.floor((vn.y0 - 26) / TS); ny <= Math.floor((vn.y1 + 60) / TS); ny++) {
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
          if (Math.abs(cx(nx) - vx) <= 34) push(ny * GW + nx);
        }
      }
      // grapple
      if (ab.grap) {
        const px_ = ax, py_ = ay - 14;
        for (let ai = 0; ai < anchors.length; ai++) {
          const a = anchors[ai];
          let lx_ = px_, ly_ = py_;
          if (Math.hypot(a.x - lx_, a.y - ly_) > MOVE.GRAPPLE_RANGE) {
            // out of reach from the ground: the explorer can jump first, then fire
            const sg = a.x > px_ ? 1 : -1, up = ENV.maxRise;
            const cands = [[px_, py_ - up], [px_ + sg * 18, py_ - up * 0.75], [px_ + sg * 30, py_ - up * 0.5]];
            let found = false;
            for (const c of cands) if (Math.hypot(a.x - c[0], a.y - c[1]) <= MOVE.GRAPPLE_RANGE && los(c[0], c[1], a.x, a.y) && !hits(c[0], c[1] + 14)) { lx_ = c[0]; ly_ = c[1]; found = true; break; }
            if (!found) continue;
          } else if (!los(px_, py_, a.x, a.y)) continue;
          for (let hi = 0; hi < hang.length; hi++) {
            const h = hang[hi]; if (h.ai !== ai || hSeen[hi]) continue;
            if (!arcAround(a, lx_, ly_, h.x, h.y)) continue;
            hSeen[hi] = 1; hq.push(hi);
          }
        }
        while (hq.length) {
          const h = hang[hq.pop()];
          const fy0 = h.y + 14, tx0 = Math.floor(h.x / TS);
          for (let dx = -5; dx <= 5; dx++) {
            const nx = tx0 + dx; if (nx < 0 || nx >= GW) continue;
            for (let ny = Math.floor((fy0 - 24) / TS); ny <= Math.floor((fy0 + 150) / TS); ny++) {
              if (ny < 0 || ny >= GH) continue;
              const ni = ny * GW + nx; if (stand[ni] < 0) continue;
              const fy = stand[ni];
              if (fy < fy0 - 22) continue;
              const drift = Math.min(70, 18 + MOVE.RUN_SPEED * Math.sqrt(2 * Math.max(0, fy - fy0) / g));
              if (Math.abs(cx(nx) - h.x) > drift || hits(cx(nx), fy0)) continue;
              let ok = true;
              for (let y = fy0; y < fy; y += 3) if (hits(cx(nx), y)) { ok = false; break; }
              if (ok) push(ni);
            }
          }
          for (let hi = 0; hi < hang.length; hi++) {
            const o = hang[hi]; if (hSeen[hi]) continue;
            const a = anchors[o.ai];
            if (o.ai === h.ai) { if (Math.abs(o.ri - h.ri) <= 2 && Math.abs(o.ti - h.ti) <= 2 && o.y >= h.y - 25 && arcAround(a, h.x, h.y, o.x, o.y)) { hSeen[hi] = 1; hq.push(hi); } }
            else if (Math.hypot(a.x - h.x, a.y - h.y) <= MOVE.GRAPPLE_RANGE
              && los(h.x, h.y, a.x, a.y) && arcAround(a, h.x, h.y, o.x, o.y)) { hSeen[hi] = 1; hq.push(hi); }
          }
        }
      }
    }
  }

  // ---- global progression: what each ability set can reach --------------------
  const AB = { base: { wj: true, dbl: false, grap: false }, grapple: { wj: true, dbl: false, grap: true }, double: { wj: true, dbl: true, grap: true } };
  const spawnCell = s => Math.floor((s.y - 1) / TS) * GW + Math.floor(s.x / TS);
  const saved = gates.map(gt => gt.open);
  gates.forEach(gt => { gt.open = false; setGatePixels(gt, false); });
  const relicDoor = gates.find(gt => gt.id === 'relic_door'), bossDoor = gates.find(gt => gt.id === 'boss_door');
  relicDoor.open = true; setGatePixels(relicDoor, true);
  const startCell = spawnCell(playerSpawn);
  const reachBase = new Uint8Array(GW * GH), reachGrap = new Uint8Array(GW * GH), reachDbl = new Uint8Array(GW * GH);
  const bossCell = spawnCell(spawns.find(s => s.type === 'boss'));
  const relicS = spawns.find(s => s.type === 'relic'), relicCell = spawnCell(relicS);
  const openGate = gt => { gt.open = true; setGatePixels(gt, true); };
  const floodFix = (reach, ab, starts) => {
    for (let pass = 0; pass < 24; pass++) {
      buildStand(); flood(starts, ab, reach, null);
      let changed = false;
      for (const s of spawns) if (s.type === 'lever' && !gates[s.gateIdx].open) {
        const lx = Math.floor(s.x / TS), ly = Math.floor((s.y - 8) / TS);
        for (let dy = -2; dy <= 2 && !gates[s.gateIdx].open; dy++) for (let dx = -2; dx <= 2; dx++) {
          const tx = lx + dx, ty = ly + dy;
          if (tx < 0 || ty < 0 || tx >= GW || ty >= GH || !reach[ty * GW + tx]) continue;
          if (Math.abs(cx(tx) - s.x) <= 24 && Math.abs(stand[ty * GW + tx] - 14 - s.y) <= 28) { openGate(gates[s.gateIdx]); changed = true; break; }
        }
      }
      if (!bossDoor.open && reach[bossCell]) { openGate(bossDoor); changed = true; }
      if (!changed) break;
    }
  };
  brkOpen = true; mark('setup');
  floodFix(reachBase, AB.base, [startCell]); mark('base');
  const relicReached = !!reachBase[relicCell];
  relicDoor.open = false; setGatePixels(relicDoor, false); memo.clear(); climbMemo.clear(); dropMemo.clear(); arcMemo.clear();   // the sanctum door slams when the relic is taken
  const cellsOf = reach => { const a = []; for (let i = 0; i < reach.length; i++) if (reach[i]) a.push(i); return a; };
  floodFix(reachGrap, AB.grapple, [relicCell].concat(cellsOf(reachBase))); mark('grapple');
  floodFix(reachDbl, AB.double, cellsOf(reachGrap)); mark('double');
  const roomList = reach => rooms.filter(r => {
    for (let ty = r.gy * CH; ty < (r.gy + r.gh / CH) * CH; ty++) for (let tx = r.gx * CW; tx < (r.gx + r.gw / CW) * CW; tx++) if (reach[ty * GW + tx]) return true;
    return false;
  }).map(r => r.id).join(' ');
  log(relicReached, 'progression: relic reachable with base moves ' + (relicReached ? 'yes' : 'NO') + ' | rooms base [' + roomList(reachBase) + ']');
  console.log('[check]      rooms +grapple [' + roomList(reachGrap) + ']');
  console.log('[check]      rooms +double  [' + roomList(reachDbl) + ']');
  const plumeCell = spawnCell(spawns.find(s => s.type === 'plume'));
  log(!reachBase[plumeCell] && !!reachGrap[plumeCell], 'progression: double-jump plume needs the grapple (base ' + (reachBase[plumeCell] ? 'reachable - BAD' : 'blocked') + ', grapple ' + (reachGrap[plumeCell] ? 'reachable' : 'BLOCKED') + ')');
  const shards = spawns.filter(s => s.type === 'shard');
  const shardsOk = shards.every(s => reachDbl[spawnCell(s)]);
  log(shardsOk, 'progression: all ' + shards.length + ' relic shards reachable with grapple + double jump ' + (shardsOk ? 'yes' : 'NO')
    + (shardsOk ? '' : ' (missing: ' + shards.filter(s => !reachDbl[spawnCell(s)]).map(s => rooms[s.room].id).join(' ') + ')'));
  gates.forEach((gt, i) => { gt.open = saved[i]; setGatePixels(gt, saved[i]); });
  memo.clear(); climbMemo.clear(); dropMemo.clear(); arcMemo.clear();

  // ---- per-section checks -------------------------------------------------------
  const abFor = need => need === 'double' ? AB.double : need === 'grapple' ? AB.grapple : AB.base;
  const lesser = need => need === 'double' ? AB.grapple : need === 'grapple' ? AB.base : null;
  for (const s of sections) {
    const a = s.ay * GW + s.ax, b = s.by * GW + s.bx, R = rooms[s.room];
    forceOpen = !s.noForce; brkOpen = !!s.brk; buildStand();
    if (stand[a] < 0 || stand[b] < 0) { log(false, R.id + ' "' + s.name + '": endpoint not standable (a ' + stand[a] + ', b ' + stand[b] + ')'); continue; }
    const bx = [Math.min(s.ax, s.bx) - 10, Math.min(s.ay, s.by) - 8, Math.max(s.ax, s.bx) + 10, Math.max(s.ay, s.by) + 14];
    const r1 = new Uint8Array(GW * GH);
    flood([a], abFor(s.need), r1, bx);
    const ok = !!r1[b];
    const span = Math.abs(s.bx - s.ax) * TS, rise = stand[a] - stand[b];
    let extra = '';
    if (s.need === 'grapple' || s.need === 'double') {
      const r0 = new Uint8Array(GW * GH);
      flood([a], lesser(s.need), r0, bx);
      const blocked = !r0[b];
      extra = '; without ' + (s.need === 'double' ? 'double jump' : 'grapple') + ' ' + (blocked ? 'blocked' : 'STILL REACHABLE');
      if (!blocked) { log(false, R.id + ' "' + s.name + '": gated section is reachable without ' + s.need); continue; }
    }
    log(ok, R.id + ' "' + s.name + '" [' + s.need + ']: span ' + span + 'px, rise ' + rise + 'px -> ' + (ok ? 'traversable' : 'NOT TRAVERSABLE') + extra);
  }
  forceOpen = false; brkOpen = false; buildStand();

  mark('sections');
  // ---- spawns -------------------------------------------------------------------
  const groundTypes = { player: 1, shrine: 1, beetle: 1, statue: 1, relic: 1, plume: 1, boss: 1 };
  for (const s of spawns) {
    const R = rooms[s.room], tx = Math.floor(s.x / TS), ty = Math.floor((s.y - 1) / TS), i = ty * GW + tx;
    let ok, note;
    if (groundTypes[s.type]) { ok = stand[i] >= 0 && Math.abs(stand[i] - s.y) <= 1; note = 'on ground'; }
    else if (s.type === 'lever') {
      ok = false; note = 'within staff reach';
      for (let dy = -2; dy <= 2 && !ok; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || stand[ny * GW + nx] < 0) continue;
        if (Math.abs(cx(nx) - s.x) <= 24 && Math.abs(stand[ny * GW + nx] - 14 - s.y) <= 28) { ok = true; break; }
      }
    } else if (s.type === 'shard') { ok = !hits(s.x, s.y); note = 'in free space'; }
    else if (s.type === 'snake') { ok = !hitsPt(s.x, s.y + 1); note = 'hanging clear'; }
    else { ok = !hitsPt(s.x, s.y + 1) && solidT(tx, ty - 1); note = 'roosting under solid'; }
    log(ok, 'spawn ' + s.type + ' ' + R.id + ' (' + tx + ',' + ty + ') ' + note);
  }
  const ms = ((typeof performance !== 'undefined') ? performance.now() : Date.now()) - t0;
  console.log('[check] ' + (fails ? fails + ' FAILURES' : 'all ' + lines.length + ' checks passed') + ' in ' + ms.toFixed(0) + ' ms');
  mark('spawns');
  return { fails, lines, env: ENV, marks, _dbg: { hits, hitsPt, stand, run, sol, special } };
}
