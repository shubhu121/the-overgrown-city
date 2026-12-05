// Headless screenshot / smoke-test driver.
//   node tools/shot.mjs <name> [query] [js-to-eval-before-shot]
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const name = process.argv[2] || 'shot';
  const query = process.argv[3] || 'manual=1&seed=1';
  const pre = process.argv[4] || '';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  const logs = [];
  page.on('console', m => { const t = m.text(); if (!t.startsWith('[check] ok')) logs.push('[' + m.type() + '] ' + t); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
  const t0 = Date.now();
  await page.goto('file://' + path.resolve(__dirname, '..', 'output', 'the-overgrown-city.html') + '?' + query);
  await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
  const loadMs = Date.now() - t0;
  let res = null;
  if (pre) res = await page.evaluate(pre);
  await page.screenshot({ path: path.resolve(__dirname, '..', 'shots', name + '.png') });
  const st = await page.evaluate(() => { const g = window.__game; return { mode: g.mode, frame: g.frame, room: g.room, section: g.section, health: g.health, fails: g.checkFailures, px: Math.round(g.player.x), py: Math.round(g.player.y) }; });
  console.log(JSON.stringify({ name, loadMs, state: st, res }));
  if (logs.length) console.log(logs.slice(0, 30).join('\n'));
  await browser.close();
})();
