// Preparation, not a shot for a video: go to the home Town (the first Quick Travel place), print
// who is there and where, the stations, the player's relationships and holdings, and save
// screenshots (SCOUT_DIR). Leaves the player in the Town.
import path from 'node:path';
import { sleep, teleport, whereAmI, npcs, zoomToScale, closePanel, myTile } from './lib.js';

const OUT = process.env.SCOUT_DIR;

export default {
  folder: '_prep',
  async setup(page) {
    await page.waitForSelector('.homestead canvas', { timeout: 60000 });
    await sleep(6000);
  },
  async run(page) {
    if ((await whereAmI(page)).gtype !== 'town') {
      await page.evaluate(() => document.querySelector('button[aria-label="Debug"]')?.click());
      const select = page.locator('.panel-container select').filter({ hasText: 'Quick Travel' }).last();
      await select.waitFor({ timeout: 15000 });
      const labels = await select.locator('option').allInnerTexts();
      console.log('places', labels.join(' | '));
      await closePanel(page); await sleep(900);
      console.log('now', JSON.stringify(await teleport(page, labels[1])));
    }
    console.log('at', JSON.stringify(await whereAmI(page)), 'tile', JSON.stringify(await myTile(page)));
    for (const n of await npcs(page, 'true')) console.log('npc', n.type, Math.round(n.x), Math.round(n.y), n.state);
    const big = await page.evaluate(() => window.__boardResources().filter((r) => r && !['deco', 'source', 'doober', 'npc', 'special'].includes(r.category)).map((r) => `${r.type}@${r.x},${r.y} ${r.category}/${r.action || ''} ${r.sizeX || r.size || 1}x${r.sizeY || r.size || 1}`));
    console.log('things', [...new Set(big)].join('\n  '));
    const p = await page.evaluate(() => JSON.parse(localStorage.getItem('player') || '{}'));
    if (process.env.MAP) console.log('rel', JSON.stringify(p.relationships));
    const have = {}; for (const i of [...(p.inventory || []), ...(p.backpack || [])]) have[i.type] = (have[i.type] || 0) + (i.quantity || 0);
    if (process.env.MAP) console.log('have', JSON.stringify(have));
    const rows = await page.evaluate(() => { const t = window.__boardTiles(); return t.map((r) => r.map((c) => (c === undefined ? ' ' : String(c)[0])).join('')); });
    const res = await page.evaluate(() => window.__boardResources().filter((r) => r && r.passable !== true).map((r) => ({ x: r.x, y: r.y, w: r.sizeX || r.size || 1, h: r.sizeY || r.size || 1 })));
    const g = rows.map((r) => r.split(''));
    for (const r of res) for (let dx = 0; dx < r.w; dx++) for (let dy = 0; dy < r.h; dy++) if (g[r.y - dy]?.[r.x + dx] !== undefined) g[r.y - dy][r.x + dx] = '#';
    if (process.env.MAP) console.log('map\n' + g.map((r, y) => String(y).padStart(2) + ' ' + r.join('')).join('\n'));
    if (OUT) {
      for (const [name, z] of [['close', 1], ['farish', 25 / 45], ['far', 14 / 45]]) { await zoomToScale(page, z); await sleep(1200); await page.screenshot({ path: path.join(OUT, `town-${name}.png`) }); }
    }
  },
};
