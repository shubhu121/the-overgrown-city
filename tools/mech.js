// Mechanics tests: scripted input against the real fixed-step simulation.
//   node tools/mech.js [scenario-name ...]
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const path = require('path');
const S = {
  jump: { setup: 'g.teleport("R01",16,14); g.step(5);', each: 'T.minY = Math.min(T.minY||1e9, game.player.y);', steps: [[1, ['jump']], [45, ['jump']]], check: '({rise: 495 - T.minY, expect: "38 px"})' },
  tapjump: { setup: 'g.teleport("R01",16,14); g.step(5);', each: 'T.minY = Math.min(T.minY||1e9, game.player.y);', steps: [[1, ['jump']], [45, []]], check: '({rise: 495 - T.minY, expect: "short hop"})' },
  doublejump: { setup: 'g.give("all"); g.teleport("R01",16,14); g.step(5);', each: 'T.minY = Math.min(T.minY||1e9, game.player.y);', steps: [[19, ['jump']], [2, []], [40, ['jump']]], check: '({rise: 495 - T.minY, expect: "about 69 px"})' },
  run: { setup: 'g.teleport("R01",16,14); g.step(5);', each: 'T.x0 = T.x0 || game.player.x;', steps: [[60, ['right']]], check: '({dx: game.player.x - T.x0, expect: "about 93 px in 60 frames"})' },
  walljump: {
    ctrl: true,
    setup: 'g.teleport("R13",13,29); g.step(5);',
    each: `const p = game.player; const L = boxHits(p.x-1, p.y-10, p.w, p.h-6), R = boxHits(p.x+1, p.y-10, p.w, p.h-6); let k = [];
      if (T.dir === undefined) T.dir = -1;
      if (p.onGround) {
        if (p.y <= 1321 && p.y > 1289) { T.dir = p.x > 3105 ? 1 : -1; T.jumped = 0; k = [T.dir < 0 ? 'left' : 'right', 'jump']; if (p.y < 1291) T.top = true; }     // on a lip: hop outward onto the mass top
        else { T.dir = -1; T.jumped = 0; k = [T.dir < 0 ? 'left' : 'right', 'jump']; }
      }
      else {
        const hit = T.dir < 0 ? L : R;
        if (hit && !T.press) { k = ['jump']; T.dir = -T.dir; T.press = 3; T.jumped = 1; T.jumps = (T.jumps || 0) + 1; }
        else { k = [T.dir < 0 ? 'left' : 'right']; if (!T.jumped && p.vy < 0) k.push('jump'); }
      }
      if (T.press > 0) T.press--;
      g.input(k); T.minY = Math.min(T.minY || 1e9, p.y);`,
    steps: [[440, []]], check: '({top: !!T.top, minY: T.minY, y: game.player.y, ground: game.player.onGround, jumps: T.jumps, expect: "stand on the mass top, y 1290"})' },
  walljump_log: {
    ctrl: true,
    setup: 'g.teleport("R13",13,29); g.step(5); T.log = [];',
    each: `const p = game.player; const L = boxHits(p.x-1, p.y-10, p.w, p.h-6), R = boxHits(p.x+1, p.y-10, p.w, p.h-6); let k = [];
      if (T.dir === undefined) T.dir = -1;
      if (p.onGround) {
        if (p.y < 1320 && p.y > 1290) { k = [p.x > 3110 ? 'right' : 'left', 'jump']; T.jumped = 1; }
        else { T.dir = -1; T.jumped = 0; k = [T.dir < 0 ? 'left' : 'right', 'jump']; }
      }
      else {
        const hit = T.dir < 0 ? L : R;
        if (hit && !T.press) { k = ['jump']; T.dir = -T.dir; T.press = 3; T.jumped = 1; T.jumps = (T.jumps || 0) + 1; }
        else { k = [T.dir < 0 ? 'left' : 'right']; if (!T.jumped && p.vy < 0) k.push('jump'); }
      }
      if (T.press > 0) T.press--;
      g.input(k);
      if (p.y < 1345) T.log.push([game.frame, Math.round(p.x), Math.round(p.y), p.vx.toFixed(1), p.vy.toFixed(1), p.onGround ? 1 : 0, L ? 1 : 0, R ? 1 : 0, T.dir, T.jumps, p.lastWall, p.wallLock, k.join('+')].join(','));`,
    steps: [[440, []]], check: '({n: T.log.length, jumps: T.jumps, y: game.player.y, log: T.log.slice(0, 70)})' },
  grapple_r02: {
    ctrl: true,
    setup: 'g.give("all"); g.teleport("R02",83,7); g.step(5); T.y0 = game.player.y;',
    each: `const p = game.player; let k = [];
      if (T.ph === undefined) T.ph = 0;
      if (T.ph === 0) { k = ['jump', 'up']; if (p.vy > -1.0 && p.y < T.y0 - 26) { k.push('grapple'); T.ph = 1; } }
      else if (T.ph === 1) { k = ['up']; if (p.state === 'swing') T.ph = 2; }
      else if (T.ph === 2) { k = ['up', 'right']; if (p.rope <= 27 && p.x > 2236) { k = ['grapple']; T.ph = 3; } }
      else k = p.x > 2290 ? ['left'] : ['right'];
      g.input(k);`,
    steps: [[200, []]], check: '({ph: T.ph, x: game.player.x, y: game.player.y, ground: game.player.onGround, expect: "on the slab, y 330"})' },
  grapple_r07: {
    ctrl: true,
    setup: 'g.give("all"); g.teleport("R07",23,12); g.step(5);',
    each: `const p = game.player; let k = [];
      if (T.ph === undefined) T.ph = 0;
      if (T.ph === 0) { k = ['right']; if (!groundAt(p.x + 5, p.y, 2, 2, false)) { k.push('jump'); T.ph = 1; } }
      else if (T.ph === 1) { k = ['right', 'jump']; if (p.vy > -0.6) { k.push('grapple'); T.ph = 2; } }
      else if (T.ph === 2) { k = ['right']; if (p.state === 'swing') T.ph = 3; }
      else if (T.ph === 3) { k = ['right']; if (p.vx > 0 && p.vy < -0.2 && p.x > p.anchor.x + 34) { k = ['grapple']; T.ph = 4; } }
      else k = p.x > 1500 ? ['left'] : ['right'];
      g.input(k);`,
    steps: [[260, []]], check: '({ph: T.ph, x: game.player.x, y: game.player.y, ground: game.player.onGround, expect: "across, x > 1485, y 1005"})' },
  relic: { setup: 'g.teleport("R15",12,12);', steps: [[30, []]], check: '({grapple: game.player.grapple, doorOpen: gates.find(q=>q.id==="relic_door").open})' },
  sanctum_exit: {
    ctrl: true,
    setup: 'g.give("all"); g.teleport("R15",48,14); g.step(5); T.y0 = game.player.y;',
    each: `const p = game.player; let k = [];
      if (T.ph === undefined) T.ph = 0;
      if (T.ph === 0) { k = ['jump', 'up']; if (p.vy > -1.0 && p.y < T.y0 - 26) { k.push('grapple'); T.ph = 1; } }
      else if (T.ph === 1) { k = ['up']; if (p.state === 'swing') T.ph = 2; }
      else if (T.ph === 2) { k = ['up', 'right']; if (p.rope <= 27 && p.x > 1240) { k = ['grapple']; T.ph = 3; } }
      else k = p.x > 1300 ? ['left'] : ['right'];
      g.input(k);`,
    steps: [[220, []]], check: '({ph: T.ph, x: game.player.x, y: game.player.y, ground: game.player.onGround, expect: "on the exit ledge, y 1740"})' },
  vine: {
    ctrl: true,
    setup: 'g.teleport("R02",88,3); g.step(5);',
    each: `const p = game.player; let k = [];
      if (T.ph === undefined) T.ph = 0;
      if (T.ph === 0) { k = ['up']; if (p.y < 232) T.ph = 1; }
      else k = ['left'];
      g.input(k);`,
    steps: [[400, []]], check: '({ph: T.ph, room: g.room, x: game.player.x, y: game.player.y, ground: game.player.onGround, expect: "R18 floor, y 225"})' },
  lever: {
    ctrl: true,
    setup: 'g.teleport("R03",26,11); g.step(5); T.lv = game.ents.find(e => e.type === "lever" && e.room === game.room);',
    each: `const p = game.player, d = T.lv.x - p.x; let k = [];
      if (Math.abs(d) > 16) k = [d > 0 ? 'right' : 'left']; else { k = [d > 0 ? 'right' : 'left']; if (p.strikeCd === 0) k.push('strike'); }
      g.input(k);`,
    steps: [[120, []]], check: '({on: T.lv.on, gate: gates.find(q=>q.id==="gate_r03").open})' },
  breakable: { setup: 'g.teleport("R04",6,11); g.step(5);', steps: [[2, ['right']], [1, ['strike']], [26, []], [1, ['strike']], [20, []]], check: '({tile: tmap[(36+12)*GW + 64+7], expect: "0 once broken"})' },
  crumble: { setup: 'g.teleport("R04",47,9); g.step(5);', steps: [[110, ['right']]], check: '({x: game.player.x, y: game.player.y, room: g.room, expect: "crossed to x > 1770 or fell to R07"})' },
  shrine: { setup: 'g.teleport("R01",22,14);', steps: [[30, []]], check: '({cp: g.checkpoint.room, tod: game.tod.phase, hp: game.health})' },
  map: { setup: 'g.teleport("R01",16,14);', steps: [[2, ['map']], [5, []], [2, ['map']], [5, []]], check: '({open: game.mapOpen, expect: false})' },
  howto: { ctrl: true, keepHowto: true, setup: '', each: 'T.n = (T.n || 0) + 1; if (T.n === 31) window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));', steps: [[40, []]], check: '({howto: game.howto, expect: "zero after a key press"})' },
  boss: {
    ctrl: true,
    setup: 'g.give("all"); g.teleport("R12",16,13); const p = game.player; p.maxHp = 99; p.hp = 99;',
    each: `const p = game.player, b = game.ents.find(e => e.type === 'boss'); let k = [];
      if (b && (game.frame % 60) === 0) T.log = (T.log || []).concat([[game.frame, b.state, b.hp, Math.round(b.x), Math.round(p.x), p.hp]]);
      if (b && !b.dead) { const dx = b.x - p.x; k = [dx > 0 ? 'right' : 'left']; if (Math.abs(dx) < 34 && p.strikeCd === 0 && !input.strike) k.push('strike'); }
      g.input(k);`,
    steps: [[1800, []]], check: '({bossDead: game.bossDead, door: gates.find(q=>q.id==="boss_door").open, hp: game.health, log: T.log})' },
  hitfeel: {
    ctrl: true,
    setup: 'g.teleport("R01",30,12); g.step(5); const b = game.ents.find(e => e.type === "beetle" && e.room === 0); T.b = b; T.x0 = b.x; T.rec = []; T.fr = 0;',
    each: `const b = T.b, p = game.player; if (T.struck) { T.fr++; T.rec.push([T.fr, Math.round(b.x - T.x0), game.freeze, game.shake.amp, Math.round(game.shake.amp * Math.max(0, 1 - game.shake.t / game.shake.dur))]); if (T.fr > 14) T.done = true; }
      else { g.input(Math.abs(b.x - p.x) < 26 ? ['right', 'strike'] : ['right']); if (b.hp < 2) { T.struck = true; T.x0 = b.x; } }`,
    steps: [[240, []]], check: '({struck: !!T.struck, rec: T.rec, expect: "freeze 5, knockback 12 px over 8 frames, shake 3 px settling over 10 frames"})' },
};
(async () => {
  const want = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const logs = [];
  page.on('console', m => { const t = m.text(); if (!t.startsWith('[check]')) logs.push('[' + m.type() + '] ' + t); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  await page.goto('file://' + path.resolve(__dirname, '..', 'output', 'the-overgrown-city.html') + '?manual=1&seed=1');
  await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
  for (const name of (want.length ? want : Object.keys(S))) {
    const sc = S[name];
    const res = await page.evaluate((sc) => {
      const g = window.__game;
      g.start(); if (!sc.keepHowto) game.howto = 0; g.input(null); for (let i = 0; i < 40; i++) stepSim();
      const T = {};
      (0, eval)('(function(g, T){' + sc.setup + '})')(g, T);
      for (const [n, keys] of sc.steps) {
        for (let i = 0; i < n; i++) {
          if (sc.each) (0, eval)('(function(g, T){' + sc.each + '})')(g, T);
          if (!sc.ctrl) g.input(keys);
          stepSim();
          if (T.done) break;
        }
        if (T.done) break;
      }
      g.input(null); g.render(); syncHook();
      return (0, eval)('(function(g, T){ return ' + sc.check + '; })')(g, T);
    }, sc);
    console.log(name, JSON.stringify(res));
  }
  if (logs.length) console.log(logs.slice(0, 20).join('\n'));
  await browser.close();
})();
