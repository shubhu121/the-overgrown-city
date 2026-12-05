// Batch screenshots: node tools/shots.js '<json list of {name, room, x, y, tod, steps, pre}>'
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const list = JSON.parse(process.argv[2]);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  const logs = [];
  page.on('console', m => { const t = m.text(); if (!t.startsWith('[check]')) logs.push('[' + m.type() + '] ' + t); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  await page.goto('file://' + path.resolve(__dirname, '..', 'output', 'the-overgrown-city.html') + '?manual=1&seed=1');
  await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
  await page.evaluate(() => { window.__game.start(); game.howto = 0; window.__game.step(40); });
  for (const s of list) {
    const st = await page.evaluate((s) => {
      const g = window.__game;
      if (s.pre) (0, eval)(s.pre);
      if (s.room) g.teleport(s.room, s.x, s.y);
      if (s.tod !== undefined) { game.tod.phase = s.tod; game.tod.clock = s.clock || 0; }
      if (s.rain !== undefined) { game.rain.on = true; game.rain.v = s.rain; game.rain.timer = 9999; }
      for (let i = 0; i < (s.steps || 20); i++) g.step(1);
      return { room: g.room, x: Math.round(g.player.x), y: Math.round(g.player.y), hp: g.health, tod: g.timeOfDay };
    }, s);
    await page.screenshot({ path: path.resolve(__dirname, '..', 'shots', s.name + '.png') });
    console.log(s.name, JSON.stringify(st));
  }
  if (logs.length) console.log(logs.slice(0, 20).join('\n'));
  await browser.close();
})();
