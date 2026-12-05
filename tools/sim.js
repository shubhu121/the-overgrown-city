// Headless simulation driver: runs the fixed-step sim and prints state.
//   node tools/sim.js "<query>" "<js expression run every N steps>" [steps] [every]
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const query = process.argv[2] || 'manual=1&seed=1';
  const expr = process.argv[3] || 'JSON.stringify({f:__game.frame, r:__game.room, x:Math.round(__game.player.x), y:Math.round(__game.player.y), st:__game.player.state, hp:__game.health})';
  const steps = parseInt(process.argv[4] || '600', 10), every = parseInt(process.argv[5] || '60', 10);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const logs = [];
  page.on('console', m => { const t = m.text(); if (!t.startsWith('[check]')) logs.push('[' + m.type() + '] ' + t); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  await page.goto('file://' + path.resolve(__dirname, '..', 'output', 'the-overgrown-city.html') + '?' + query);
  await page.waitForFunction(() => window.__game && window.__game.frame >= 0, null, { timeout: 60000 });
  for (let i = 0; i < steps; i += every) {
    const r = await page.evaluate('(()=>{ for (let k=0;k<' + every + ';k++) window.__game.step(1); return ' + expr + '; })()');
    console.log(typeof r === 'string' ? r : JSON.stringify(r));
  }
  if (logs.length) console.log(logs.slice(0, 20).join('\n'));
  await browser.close();
})();
