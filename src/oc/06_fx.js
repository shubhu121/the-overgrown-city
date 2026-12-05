// ============================================================================
// FX — particles on the pixel grid, stepped light pools with dithered halos,
// screen shake, hit freeze and short verlet chains. Screen y grows downward:
// anything that falls GAINS y every frame; anything that rises loses y.
// ============================================================================
const PT = { DUST: 0, LEAF: 1, SPARK: 2, SMOKE: 3, MIST: 4, RAIN: 5, SPRAY: 6, FIREFLY: 7, DEBRIS: 8, DRIP: 9, GLINT: 10 };
const parts = [];
function addPart(type, x, y, vx, vy, life, col, o) {
  if (parts.length > 800) parts.shift();
  const p = { type, x, y, vx, vy, life, max: life, col, seed: (vrng() * 1000) | 0, o: o || 0 };
  parts.push(p);
  return p;
}
function burst(type, n, x, y, speed, life, cols, o) {
  for (let i = 0; i < n; i++) {
    const a = vrng() * Math.PI * 2, s = speed * (0.35 + vrng() * 0.65);
    addPart(type, x + (vrng() - 0.5) * 4, y + (vrng() - 0.5) * 4, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + vrng() * 0.6), cols[(vrng() * cols.length) | 0], o);
  }
}
function updateParts() {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life--;
    if (p.life <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
    switch (p.type) {
      case PT.RAIN:                                   // falls: y increases
        p.x += p.vx; p.y += p.vy;
        if (solidAt(p.x, p.y)) { p.life = 0; if (vrng() < 0.45) addPart(PT.SPRAY, p.x, p.y - 1, -p.vx * 0.3, -0.9, 5, C.PALE); }
        break;
      case PT.LEAF:                                   // falls, swaying
        p.vy += 0.035; p.vx += Math.sin(game.t * 3 + p.seed) * 0.03 - p.vx * 0.02; if (p.vy > 1.1) p.vy = 1.1;
        p.x += p.vx; p.y += p.vy;
        if (solidAt(p.x, p.y)) p.life = 0;
        break;
      case PT.DUST:                                   // kicked up, settles
        p.vy += 0.05; p.vx *= 0.93; p.x += p.vx; p.y += p.vy;
        if (solidAt(p.x, p.y)) { p.y -= 1; p.vy = 0; p.vx *= 0.6; }
        break;
      case PT.DEBRIS:                                 // heavy, bounces
        p.vy += 0.22; p.x += p.vx; p.y += p.vy;
        if (solidAt(p.x, p.y)) { p.y -= 1; p.vy *= -0.3; p.vx *= 0.6; }
        break;
      case PT.SPRAY:                                  // up, then down under gravity
        p.vy += 0.18; p.x += p.vx; p.y += p.vy;
        break;
      case PT.SPARK:                                  // rises
        p.vy -= 0.03; p.vx *= 0.96; p.vy *= 0.97; p.x += p.vx; p.y += p.vy;
        break;
      case PT.SMOKE:                                  // rises, drifts downwind
        p.vy -= 0.012; p.vx += 0.003 * (1 + gustAt(p.x, game.t)); p.x += p.vx; p.y += p.vy;
        break;
      case PT.MIST:                                   // drifts sideways, slowly
        p.x += p.vx; p.y += p.vy;
        break;
      case PT.FIREFLY:                                // wanders, drifting upward
        p.vx += (vrng() - 0.5) * 0.06; p.vy += (vrng() - 0.5) * 0.06 - 0.006; p.vx *= 0.97; p.vy *= 0.97;
        if (p.vx > 0.4) p.vx = 0.4; if (p.vx < -0.4) p.vx = -0.4; if (p.vy > 0.08) p.vy = 0.08; if (p.vy < -0.4) p.vy = -0.4;
        p.x += p.vx; p.y += p.vy;
        break;
      case PT.DRIP:                                   // falls
        p.vy += 0.2; p.x += p.vx; p.y += p.vy;
        if (solidAt(p.x, p.y)) { p.life = 0; addPart(PT.SPRAY, p.x, p.y - 1, 0, -0.7, 4, C.PALE); }
        break;
      default: break;
    }
  }
}
function drawParts(cam) {
  const cx = Math.round(cam.x), cy = Math.round(cam.y);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], x = Math.round(p.x) - cx, y = Math.round(p.y) - cy;
    if (x < -14 || x > W + 14 || y < -14 || y > H + 14) continue;
    switch (p.type) {
      case PT.RAIN: px(x, y, p.col); px(x - 1, y - 2, p.col); px(x - 2, y - 4, p.col); break;   // short slanted streak
      case PT.LEAF: px(x, y, p.col); px(x + 1, y, p.col); if (p.life & 1) px(x, y + 1, C.JUNG3); break;
      case PT.DUST: if (p.life > p.max * 0.5 || (p.life & 1)) px(x, y, p.col); break;
      case PT.DEBRIS: px(x, y, p.col); if (p.life > 4) px(x + 1, y, p.col); break;
      case PT.SPRAY: px(x, y, p.col); break;
      case PT.SPARK: px(x, y, p.life > p.max * 0.6 ? C.WHITE : p.life > p.max * 0.3 ? C.YELLOW : p.col); break;
      case PT.SMOKE:
        if (p.life > p.max * 0.6) { px(x, y, p.col); px(x + 1, y, p.col); }
        else if (p.life > p.max * 0.3) px(x, y, p.col);
        else if (p.life & 1) px(x, y, p.col);
        break;
      case PT.MIST: {
        const r = p.o || 10;
        for (let j = -2; j <= 2; j++) for (let k = -r; k <= r; k++) if (((x + k) + (y + j)) & 1 && Math.abs(k) + Math.abs(j) * 3 < r) px(x + k, y + j, p.col);
        break;
      }
      case PT.FIREFLY: {
        const k = (p.life + p.seed) % 44;
        if (k < 30) {
          px(x, y, C.YELLOW);
          if (k < 8) { px(x - 1, y, C.YELLOW); px(x + 1, y, C.YELLOW); px(x, y - 1, C.YELLOW); px(x, y + 1, C.YELLOW); }
        }
        break;
      }
      case PT.DRIP: px(x, y, p.col); px(x, y - 1, p.col); break;
      case PT.GLINT: px(x, y, p.col); px(x - 1, y, p.col); px(x + 1, y, p.col); px(x, y - 1, p.col); px(x, y + 1, p.col); break;
      default: break;
    }
  }
}

// ---- lights: stepped pools with ordered-dither edges ---------------------------
const dynLights = [];
function flashLight(x, y, r, kind, frames) { dynLights.push({ x, y, r, kind, t: frames, max: frames }); }
function stampLight(sx, sy, r, kind) {              // screen coordinates
  const x0 = Math.max(0, sx - r), x1 = Math.min(W - 1, sx + r), y0 = Math.max(0, sy - r), y1 = Math.min(H - 1, sy + r);
  const r2 = r * r, base = kind * 3;
  for (let y = y0; y <= y1; y++) {
    const dy = y - sy, row = y * W;
    for (let x = x0; x <= x1; x++) {
      const dx = x - sx, q = (dx * dx + dy * dy) * 16 / r2;
      if (q >= 16) continue;
      const b = BAYER4[(x & 3) | ((y & 3) << 2)];
      let lvl = 3;
      if (q > 3.2 + b * 0.25) lvl = 2;
      if (q > 8 + b * 0.25) lvl = 1;
      if (q > 12.6 + b * 0.2) lvl = 0;              // outer dithered halo
      if (lvl) { const p = row + x, cur = lb[p]; if (cur === 0 || (cur - 1) % 3 < lvl) lb[p] = base + lvl; }
    }
  }
}

// ---- screen shake ---------------------------------------------------------------
function addShake(amp, dur) {
  const s = game.shake;
  if (s.t >= s.dur || amp >= s.amp * (1 - s.t / s.dur)) { s.amp = amp; s.dur = dur; s.t = 0; }
}
function shakeXY() {
  const s = game.shake;
  if (s.t >= s.dur) return [0, 0];
  const m = Math.round(s.amp * (1 - s.t / s.dur));
  return [Math.round((vrng() * 2 - 1) * m), Math.round((vrng() * 2 - 1) * m)];
}

// ---- short verlet chains (scarf, cloak, banners, ropes) -------------------------
function Chain(n, seg) {
  this.n = n; this.seg = seg;
  this.x = new Float32Array(n); this.y = new Float32Array(n); this.px = new Float32Array(n); this.py = new Float32Array(n);
}
Chain.prototype.reset = function (x, y, dx, dy) {
  for (let i = 0; i < this.n; i++) { this.x[i] = this.px[i] = x + dx * i * this.seg; this.y[i] = this.py[i] = y + dy * i * this.seg; }
};
Chain.prototype.step = function (ax, ay, gx, gy, damp, floorY) {
  this.x[0] = ax; this.y[0] = ay; this.px[0] = ax; this.py[0] = ay;
  for (let i = 1; i < this.n; i++) {
    const vx = (this.x[i] - this.px[i]) * damp, vy = (this.y[i] - this.py[i]) * damp;
    this.px[i] = this.x[i]; this.py[i] = this.y[i];
    this.x[i] += vx + gx; this.y[i] += vy + gy;
  }
  for (let it = 0; it < 3; it++) for (let i = 1; i < this.n; i++) {
    const dx = this.x[i] - this.x[i - 1], dy = this.y[i] - this.y[i - 1], d = Math.sqrt(dx * dx + dy * dy) || 0.001, k = (d - this.seg) / d;
    this.x[i] -= dx * k; this.y[i] -= dy * k;
  }
  if (floorY !== undefined) for (let i = 1; i < this.n; i++) if (this.y[i] > floorY) { this.y[i] = floorY; this.px[i] = this.x[i]; }
};
function drawChain(ch, c, c2) {
  for (let i = 1; i < ch.n; i++) {
    line(ch.x[i - 1], ch.y[i - 1], ch.x[i], ch.y[i], c);
    if (c2 !== undefined && i === ch.n - 1) px(Math.round(ch.x[i]), Math.round(ch.y[i]), c2);
  }
}
function drawChain2(ch, c, c2) {                    // two-pixel ribbon
  for (let i = 1; i < ch.n; i++) {
    line(ch.x[i - 1], ch.y[i - 1], ch.x[i], ch.y[i], c);
    line(ch.x[i - 1], ch.y[i - 1] + 1, ch.x[i], ch.y[i] + 1, i === ch.n - 1 ? c2 : c);
  }
}
