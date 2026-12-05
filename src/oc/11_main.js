// ============================================================================
// MAIN — game state, the fixed 60 Hz step, the render pipeline, test hooks
// and boot. Everything random comes from the seeded streams, so a run is
// deterministic from ?seed= (default 1).
// ============================================================================
const game = {
  mode: 'attract', frame: 0, t: 0, room: 0, roomObj: null, cam: { x: 0, y: 0 },
  tod: { phase: 0, blend: 0, clock: 0, night: 0 }, flash: 0, flashT: 0, thunderT: 0,
  rain: { v: 0, on: false, timer: 1500 }, freeze: 0, shake: { amp: 0, t: 1, dur: 1 },
  player: null, ents: [], projs: [], taken: {}, bossDead: false, breakHits: 0, bossBar: 0, boss: [],
  explored: null, checkpoint: null, msg: null, wipe: null, howto: 0, howtoGrace: 0, mapOpen: false, paused: false,
  gameOver: false, deadT: 0, inp: null, demoI: 0, demoWait: 0, demoT: 0, soundHint: 900, section: '', checks: null,
};
const TOD_FRAMES = 4500, TOD_BLEND = 720;
const INTERIOR = { canopy: 0, court: 0, ruin: 0.2, flooded: 0.3, tunnel: 0.35, crystal: 0.3, temple: 0.35, vault: 0.35 };
const WETNESS = { canopy: 0.1, court: 0.1, ruin: 0.7, tunnel: 0.55, flooded: 0.9, crystal: 0.5, temple: 0.85, vault: 0.7 };

function mix32(a, b, t) {
  const ar = a & 255, ag = (a >>> 8) & 255, ab = (a >>> 16) & 255, br = b & 255, bg = (b >>> 8) & 255, bb = (b >>> 16) & 255;
  return (0xff000000 | (Math.round(ab + (bb - ab) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ar + (br - ar) * t)) >>> 0;
}
function camTarget() {
  const p = game.player, R = game.roomObj;
  let tx = p.x + p.face * 22 - W / 2, ty = p.y - 22 - H * 0.56;
  tx = R.x1 - R.x0 <= W ? R.x0 : Math.max(R.x0, Math.min(R.x1 - W, tx));
  ty = R.y1 - R.y0 <= H ? R.y0 : Math.max(R.y0, Math.min(R.y1 - H, ty));
  return [tx, ty];
}
function snapCamera() { const c = camTarget(); game.cam.x = c[0]; game.cam.y = c[1]; }
function resetWorld() {
  gates.forEach(g => { g.open = g.id === 'relic_door'; g.anim = g.open ? 1 : 0; });
  cst.fill(0); ctm.fill(0);
  for (const r of rooms) r.art = null;
  game.taken = {}; game.bossDead = false; game.explored = new Uint8Array(rooms.length);
  game.checkpoint = { x: playerSpawn.x, y: playerSpawn.y, room: playerSpawn.room };
  game.player = makePlayer(playerSpawn.x, playerSpawn.y);
  game.room = playerSpawn.room; game.roomObj = rooms[game.room]; game.explored[game.room] = 1;
  game.tod = { phase: 0, blend: 0, clock: 0, night: 0 };
  game.rain = { v: 0, on: false, timer: 1500 };
  game.msg = null; game.gameOver = false; game.deadT = 0; game.freeze = 0; game.mapOpen = false; game.paused = false; game.bossBar = 0; game.breakHits = 0;
  game.flash = 0; game.flashT = 0; game.thunderT = 0; game.howto = 0;
  parts.length = 0; dynLights.length = 0;
  spawnEntities();
  snapCamera();
  game.demoI = 0; game.demoWait = 0; game.demoT = 0;
  AudioSys.setArea(game.roomObj.music);
}
function startGame() {
  resetWorld();
  game.mode = 'play'; game.howto = 8 * SIM_HZ; game.howtoGrace = 24;
  game.wipe = { t: 0, dur: 30, kind: 'room' };
  AudioSys.sfx('checkpoint');
}
function respawn() {
  const old = game.player, cp = game.checkpoint, p = makePlayer(cp.x, cp.y);
  p.maxHp = old.maxHp; p.hp = p.maxHp; p.grapple = old.grapple; p.dbl = old.dbl;
  game.player = p; game.gameOver = false; game.deadT = 0; game.room = cp.room; game.roomObj = rooms[cp.room];
  game.projs = []; spawnCreatures(); snapCamera(); AudioSys.setArea(game.roomObj.music);
  game.msg = { text: 'RETURNED TO THE SHRINE', t: 150 };
}
function sectionAt(x, y) {
  for (const s of sections) {
    const x0 = Math.min(s.ax, s.bx) * TS - 8, x1 = Math.max(s.ax, s.bx) * TS + TS + 8, y0 = Math.min(s.ay, s.by) * TS - 8, y1 = Math.max(s.ay, s.by) * TS + TS + 8;
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return rooms[s.room].id + ' ' + s.name;
  }
  return rooms[game.room].id + ' ' + rooms[game.room].name;
}

function updateTod() {
  const td = game.tod;
  td.clock++;
  if (td.clock >= TOD_FRAMES) { td.clock = 0; td.phase = (td.phase + 1) & 3; }
  td.blend = Math.max(0, (td.clock - (TOD_FRAMES - TOD_BLEND)) / TOD_BLEND);
  td.night = td.phase === 2 ? 1 : td.phase === 1 ? td.blend : td.phase === 3 ? 1 - td.blend : 0;
}
const FLASH_SEQ = [0.95, 0.7, 0.25, 0.1, 0.8, 0.5, 0.3, 0.15, 0.08, 0.3, 0.15, 0.07, 0.03, 0];
function updateWeather() {
  const r = game.rain, open = game.roomObj.biome === 'canopy' || game.roomObj.biome === 'court';
  r.timer--;
  if (r.timer <= 0) { r.on = !r.on; r.timer = r.on ? 1400 + Math.floor(vrng() * 1200) : 1600 + Math.floor(vrng() * 1800); }
  r.v = approach(r.v, open && r.on ? 1 : 0, 0.008);
  if (open && r.v > 0.4 && game.tod.night > 0.3) {
    if (game.thunderT > 0) { game.thunderT--; if (game.thunderT === 0) AudioSys.sfx('thunder'); }
    else if (vrng() < 0.0022) { game.flashT = FLASH_SEQ.length; game.thunderT = 26 + Math.floor(vrng() * 30); }
  }
  game.flash = game.flashT > 0 ? FLASH_SEQ[FLASH_SEQ.length - game.flashT] : 0;
  if (game.flashT > 0) game.flashT--;
}
function ambient() {
  const room = game.roomObj, v = game.cam, b = room.biome, t = game.t;
  if (game.rain.v > 0.05) {
    const n = Math.round(game.rain.v * 5 + vrng());
    for (let i = 0; i < n; i++) addPart(PT.RAIN, v.x - 30 + vrng() * (W + 80), v.y - 6 - vrng() * 10, 1.2, 5.2 + vrng(), 90, vrng() < 0.3 ? C.MIST : C.PALE);
  }
  if (b === 'canopy' || b === 'court') {
    if (gustAt(v.x + vrng() * W, t) > 0.5 && vrng() < 0.07) addPart(PT.LEAF, v.x + vrng() * W, v.y + vrng() * 30, 0.4 + vrng() * 0.5, 0.2, 220, vrng() < 0.5 ? C.JUNG4 : C.JUNG5);
    if (game.tod.night > 0.4 && vrng() < 0.02) addPart(PT.FIREFLY, v.x + vrng() * W, v.y + 80 + vrng() * 120, 0, -0.1, 300, C.YELLOW);
  }
  if (room.waters.length && vrng() < 0.03) {
    const w = room.waters[(vrng() * room.waters.length) | 0];
    addPart(PT.MIST, w.x0 + vrng() * (w.x1 - w.x0), w.y - 3 - vrng() * 4, (vrng() - 0.5) * 0.16, -0.01, 260, C.MIST, 14);
  }
  if ((b === 'tunnel' || b === 'flooded' || b === 'temple' || b === 'vault' || b === 'crystal') && vrng() < 0.012) {
    const x = v.x + vrng() * W; let y = v.y + vrng() * H, n = 0;
    while (n < 100 && !solidAt(x, y)) { y--; n++; }
    if (n > 8 && n < 100) { addPart(PT.DRIP, x, y + 1, 0, 0.5, 120, C.PALE); if (vrng() < 0.5) AudioSys.sfx('drip', { vol: 0.5, pan: (x - v.x - W / 2) / (W / 2) }); }
  }
  for (const d of room.decos) if (d.kind === 'brazier' && vrng() < 0.12) {
    addPart(PT.SPARK, d.x + (vrng() - 0.5) * 5, d.y - 14, (vrng() - 0.5) * 0.5, -0.9, 26, vrng() < 0.5 ? C.ORANGE : C.YELLOW);
    if (vrng() < 0.2) addPart(PT.SMOKE, d.x, d.y - 18, 0, -0.5, 50, C.STONE2);
  }
  for (const l of room.lights) if (l.src === 'crystal' && vrng() < 0.012) addPart(PT.GLINT, l.x + (vrng() - 0.5) * 12, l.y + (vrng() - 0.5) * 12, 0, 0, 12, C.WHITE);
}
function updateRoom() {
  const p = game.player, ri = roomIndexAt(p.x, p.y - 10);
  if (ri >= 0 && ri !== game.room) {
    game.room = ri; game.roomObj = rooms[ri]; game.explored[ri] = 1;
    snapCamera();
    game.wipe = { t: 0, dur: 14, kind: 'room' };
    AudioSys.setArea(game.roomObj.music);
  }
  const c = camTarget(), cam = game.cam;
  cam.x += (c[0] - cam.x) * 0.12; cam.y += (c[1] - cam.y) * 0.1;
}
function updateWipe() {
  const w = game.wipe;
  if (!w) return;
  w.t++;
  if (w.t === Math.floor(w.dur / 2) && w.cb) w.cb();
  if (w.t >= w.dur) game.wipe = null;
}

function stepSim() {
  game.frame++;
  pollInput();
  const fresh = input.anyKey;
  input.anyKey = false;
  if (input.pmute) AudioSys.toggleMute();
  if (game.mode === 'attract') {
    if (fresh) { startGame(); syncHook(); return; }
    game.inp = autopilot(game.player);
    game.demoT++;
    if (!game.wipe && (game.demoI >= DEMO.length || game.demoT > 4200)) { game.wipe = { t: 0, dur: 40, kind: 'room', cb: resetWorld }; game.demoT = 0; }
  } else {
    game.inp = input;
    if (input.pm) game.mapOpen = !game.mapOpen;
    if (input.ppause) { game.paused = !game.paused; game.howto = 0; }
    if (game.howto > 0) {
      game.howto--;
      if (game.howtoGrace > 0) game.howtoGrace--; else if (fresh) game.howto = 0;
    }
  }
  game.shake.t++;
  updateWipe();
  if (game.soundHint > 0 && AudioSys.isStarted()) game.soundHint--;
  if (game.freeze > 0) {                               // hit freeze: the world holds still, flashes and light decay
    game.freeze--;
    if (game.player.flash > 0) game.player.flash--;
    for (const e of game.ents) if (e.flash > 0) e.flash--;
    for (let i = dynLights.length - 1; i >= 0; i--) if (--dynLights[i].t <= 0) dynLights.splice(i, 1);
    return;
  }
  if (game.mapOpen || game.paused) return;
  game.t += 1 / SIM_HZ;
  updateTod();
  updateWeather();
  const p = game.player;
  updatePlayer(p);
  updatePlayerChains(p);
  updateEnts();
  updateGates();
  updateParts();
  for (let i = dynLights.length - 1; i >= 0; i--) if (--dynLights[i].t <= 0) dynLights.splice(i, 1);
  ambient();
  updateRoom();
  if (game.gameOver) {
    game.deadT++;
    if (game.deadT === 70) game.wipe = { t: 0, dur: 44, kind: 'room', cb: respawn };
  }
  game.boss = game.ents.filter(e => e.type === 'boss');
  game.section = sectionAt(p.x, p.y);
  AudioSys.tick(game.frame);
  AudioSys.setRain(game.rain.v);
  AudioSys.setWet(WETNESS[game.roomObj.biome] || 0.3);
  AudioSys.setNight(game.tod.night);
  if (!p.hook && p.state !== 'swing') AudioSys.loop('grapple', false);
}

// ---- render -----------------------------------------------------------------------
function stampLights(room, view) {
  const night = game.tod.night, tick = Math.floor(game.frame / 7);
  for (const l of room.lights) {
    let r = l.r;
    if (l.src === 'window') { if (night < 0.05) continue; r *= 0.6 + 0.4 * night; }
    else if (l.src === 'lamp') r *= 0.55 + 0.45 * night;
    r += Math.floor(hash2(tick, l.x, 5) * 3) - 1;                    // flicker in small whole-pixel steps
    stampLight(Math.round(l.x - view.x), Math.round(l.y - view.y), Math.round(r), l.kind);
  }
  for (const e of game.ents) {
    if (e.room !== game.room || e.taken) continue;
    if (e.type === 'relic') stampLight(Math.round(e.x - view.x), Math.round(e.y - 12 - view.y), 46 + (tick & 1), 2);
    else if (e.type === 'plume') stampLight(Math.round(e.x - view.x), Math.round(e.y - 10 - view.y), 34, 2);
    else if (e.type === 'shard') stampLight(Math.round(e.x - view.x), Math.round(e.y - 8 - view.y), 18, 2);
    else if (e.type === 'shrine' && e.lit) stampLight(Math.round(e.x - view.x), Math.round(e.y - 12 - view.y), 38 + (tick % 3), 2);
    else if (e.type === 'boss' && e.state !== 'sleep') stampLight(Math.round(e.x - view.x), Math.round(e.y - 22 - view.y), e.state === 'volley' ? 52 : 34, 1);
  }
  for (const d of dynLights) stampLight(Math.round(d.x - view.x), Math.round(d.y - view.y), Math.round(d.r * (0.5 + 0.5 * d.t / d.max)), d.kind);
}
function drawWater(room, view, t) {
  const cx = Math.round(view.x), cy = Math.round(view.y);
  for (const w of room.waters) {
    const x0 = Math.max(0, w.x0 - cx), x1 = Math.min(W, w.x1 - cx), ys = w.y - cy, deep = w.depth > 12;
    if (x1 <= x0 || ys >= H || ys + w.depth <= 0) continue;
    for (let x = x0; x < x1; x++) {
      const shore = Math.min(x - (w.x0 - cx), (w.x1 - cx) - 1 - x);
      const near = Math.max(0, 1 - shore / 28);                   // lighter near the shore, where it mirrors the sky
      for (let d = 0; d < w.depth; d++) {
        const y = ys + d;
        if (y < 0 || y >= H) continue;
        const srcY = ys - 1 - Math.floor(d * 1.5);                // squashed reflection
        const shift = Math.round(Math.sin(d * 0.8 + t * 2.4 + x * 0.05) * (0.5 + d * 0.07));   // each row shifted by a whole pixel
        const sx = Math.max(0, Math.min(W - 1, x + shift));
        const src = (srcY >= 0 && srcY < H) ? fb[srcY * W + sx] : lutDark[C.NAVY];
        const k = d / Math.max(1, w.depth);
        let base = deep ? (k < 0.22 ? C.TEAL0 : k < 0.6 ? C.NAVY : C.INK2) : (k < 0.45 ? C.TEAL1 : k < 0.8 ? C.TEAL0 : C.NAVY);
        if (!deep && near > 0.45 && BAYER4[(x & 3) | ((y & 3) << 2)] < near * 9) base = C.PALE;
        fb[y * W + x] = mix32(lutDark[base], src, Math.max(0.1, (0.6 - k * 0.45) * (0.5 + 0.5 * near)));
      }
      if (ys >= 0 && ys < H) {                                    // small lapping dashes along the surface
        const dash = (x + Math.floor(t * 7)) % 13;
        if (shore < 3) fb[ys * W + x] = lutDark[C.WHITE];
        else if (dash < 4) fb[ys * W + x] = lutDark[C.PALE];
      }
    }
  }
}
function render() {
  const t = game.t, room = game.roomObj, cam = game.cam, sh = shakeXY();
  const view = { x: Math.round(cam.x) + sh[0], y: Math.round(cam.y) + sh[1] };
  setLUT(game.tod.phase, game.tod.blend, game.flash, INTERIOR[room.biome] || 0);
  lb.fill(0);
  setSky(room.biome);
  drawSky(room.biome, game.tod, t, view.x);
  drawParallax(room, view, t, 0);
  stampLights(room, view);
  drawWorld(room, view, t);
  drawEnts(view, t, 0);
  drawWaterfalls(room, view, t);
  drawPlayer(game.player, view, t);
  drawEnts(view, t, 1);
  drawProjs(view);
  drawWater(room, view, t);
  drawParts(view);
  lb.fill(0);
  drawParallax(room, view, t, 1);                                 // foreground silhouettes pass in front
  drawUi();
  present();
}

// ---- test hooks --------------------------------------------------------------------
function syncHook() {
  const g = window.__game, p = game.player;
  if (!g) return;
  g.mode = game.mode; g.gameOver = game.gameOver; g.frame = game.frame;
  g.player.x = p.x; g.player.y = p.y; g.player.vx = p.vx; g.player.vy = p.vy; g.player.state = p.state; g.player.onGround = p.onGround;
  g.player.face = p.face; g.player.grapple = p.grapple; g.player.doubleJump = p.dbl;
  g.health = p.hp; g.maxHealth = p.maxHp;
  g.collectibles.relic = p.grapple; g.collectibles.plume = p.dbl;
  g.collectibles.shards = game.ents.filter(e => e.type === 'shard' && e.taken).map(e => rooms[e.room].id);
  g.checkpoint = { room: rooms[game.checkpoint.room].id, x: game.checkpoint.x, y: game.checkpoint.y };
  g.room = game.roomObj.id; g.roomName = game.roomObj.name; g.section = game.section;
  g.enemies = game.ents.filter(e => e.hp && !e.dead && e.room === game.room).map(e => ({ type: e.type, x: Math.round(e.x), y: Math.round(e.y), hp: e.hp, state: e.state }));
  g.timeOfDay = TOD_NAMES[game.tod.phase]; g.rain = game.rain.v; g.checkFailures = game.checks ? game.checks.fails : -1;
}
function installHooks() {
  window.__game = {
    mode: 'attract', gameOver: false, frame: 0, seed: SEED, section: '', room: '', roomName: '', health: 0, maxHealth: 0, timeOfDay: 'day', rain: 0, checkFailures: -1,
    player: { x: 0, y: 0, vx: 0, vy: 0, state: 'normal', onGround: false, face: 1, grapple: false, doubleJump: false },
    collectibles: { shards: [], relic: false, plume: false }, checkpoint: null, enemies: [],
    step: n => { for (let i = 0; i < (n || 1); i++) stepSim(); render(); syncHook(); },
    input: keys => injectInput(keys),
    render: () => { render(); syncHook(); },
    start: () => { startGame(); render(); syncHook(); },
    teleport: (roomId, tx, ty) => {
      const r = rooms.find(q => q.id === roomId);
      if (!r) return false;
      const p = game.player; p.x = (r.gx * CW + tx) * TS + 7; p.y = (r.gy * CH + ty) * TS + TS; p.vx = 0; p.vy = 0; p.state = 'normal'; p.hook = null; p.anchor = null;
      game.room = r.idx; game.roomObj = r; game.explored[r.idx] = 1; snapCamera(); render(); syncHook(); return true;
    },
    give: what => { const p = game.player; if (what === 'grapple' || what === 'all') p.grapple = true; if (what === 'double' || what === 'all') p.dbl = true; },
  };
}
function particleChecks() {
  const keep = parts.length;
  const r = addPart(PT.RAIN, 4000, 300, 1.2, 5.5, 60, C.PALE), y0 = r.y;
  for (let i = 0; i < 12; i++) updateParts();
  const rainY = r.y;
  const s = addPart(PT.SPARK, 4000, 300, 0, -1, 60, C.YELLOW), sy0 = s.y;
  for (let i = 0; i < 12; i++) updateParts();
  console.log('[check] ' + (rainY > y0 && s.y < sy0 ? 'ok   ' : 'FAIL ') + 'particles: rain falls (y ' + y0 + ' -> ' + rainY.toFixed(1) + '), sparks rise (y ' + sy0 + ' -> ' + s.y.toFixed(1) + ')');
  parts.length = keep;
}

function boot() {
  initCanvas();
  artInit();
  inputInit();
  installHooks();
  resetWorld();
  game.checks = runLevelChecks();
  particleChecks();
  if (URLP.get('play')) startGame();
  const dbg = URLP.get('room');
  if (dbg) window.__game.teleport(dbg, parseInt(URLP.get('x') || '4', 10), parseInt(URLP.get('y') || '12', 10));
  if (URLP.get('tod')) { game.tod.phase = parseInt(URLP.get('tod'), 10) & 3; game.tod.clock = 0; updateTod(); }
  render(); syncHook();
  if (URLP.get('manual')) return;                               // tests drive the sim through __game.step()
  let last = performance.now(), acc = 0;
  const loop = ts => {
    requestAnimationFrame(loop);
    acc += Math.min(100, ts - last); last = ts;
    let n = 0;
    while (acc >= 1000 / SIM_HZ && n < 4) { stepSim(); acc -= 1000 / SIM_HZ; n++; }
    if (n === 4) acc = 0;
    render(); syncHook();
  };
  requestAnimationFrame(loop);
}
boot();
