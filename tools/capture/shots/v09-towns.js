// V9 Towns (landscape, for YouTube): a tour of the Frontier's walled towns, a walk or a fight in
// each. One take per town:
//
//   CAPTURE_WIDE=1 node capture.js shot v09-towns@<stop>   -> ads/vvgame/video/raw-wide/v09-towns/<stop>.rec
//
// The rules are V4's (v04-exploring.js, whose walk and fight this reuses): the player is always
// going somewhere (one heading per walk), stands on the enemy's own row for every blow, and the
// zoom changes inside the take (a walk starts close and pulls out, or the reverse; a fight starts
// wide and goes in close at the first blow). Every take heals first, arrives by the developer
// teleport and parks back at Titania's Bower. What a take changes for real: health, kills (xp,
// drops). Never 1016101 (the owner's test grid).
import { sleep, zoomToScale, whereAmI, park, health, healUp, teleport, clickTile, arrive, myTile, equipWeapon } from './lib.js';
import { go, stroll, fight, CLOSE, FARISH } from './v04-exploring.js';

// Walk to a tile that is in the picture (A* does the routing); three tries, then it is an error.
async function walkTo(page, x, y, ms = 6000) {
  for (let i = 0; i < 3; i++) { await clickTile(page, x, y); if (await arrive(page, x, y, ms)) return; }
  throw new Error(`did not reach ${x},${y}: at ${JSON.stringify(await myTile(page))}`);
}

// A walk along named tiles: `pre` off camera (at the wide zoom, where a tap reaches far), then
// `via` on camera, ONE way, with the zoom changed during the first leg; then the stop's fight,
// if it has one (the fight goes in close at its first blow).
async function route(page, ctx, s) {
  const { mark } = ctx;
  await zoomToScale(page, FARISH);
  for (const [x, y] of s.pre || []) await walkTo(page, x, y);
  await zoomToScale(page, s.start);
  await sleep(500);
  mark('go');
  for (const [i, [x, y]] of s.via.entries()) {
    await clickTile(page, x, y);
    if (i === 0) { await sleep(450); await page.keyboard.press(s.start === CLOSE ? '-' : '='); mark('zoom'); }
    if (!(await arrive(page, x, y, 6000))) { await clickTile(page, x, y); if (!(await arrive(page, x, y, 6000))) throw new Error(`did not reach ${x},${y}: at ${JSON.stringify(await myTile(page))}`); }
  }
  console.log('  walked to', JSON.stringify(await myTile(page)));
  if (s.foe) { if (s.start !== CLOSE) { await page.keyboard.press('-'); await sleep(300); } await fight(page, ctx, s.foe); }
  else await sleep(500);
}

const STOPS = {
  windsor: { place: 1012276, start: FARISH, act: fight, foe: { type: 'Coyote', kills: 2, ms: 14000 } },      // Snug's corner: two coyotes beside the arrival tile
  harfleur: { place: 1013501, start: CLOSE, act: route, pre: [[50, 40]], via: [[56, 41], [63, 41]] },         // the island town: across its garden and out the east gate onto the causeway
  angelo: { place: 1014204, start: FARISH, act: fight, foe: { type: 'Bear', kills: 1, ms: 16000 } },         // Angelo's Keep: bears in the Duke's gardens
  valdoria: { place: 1014504, start: CLOSE, act: route, pre: [[6, 29], [2, 34]], via: [[10, 34]], foe: { type: 'Zombie', kills: 1, ms: 22000 } },   // the long bridge east of the town, and the zombies on it
  navarre: { place: 1015356, start: CLOSE, act: route, via: [[13, 53], [12, 58], [22, 60], [32, 60]] },      // down the lane from Snug and east along the road
  sunflower: { place: 1011663, start: FARISH, act: fight, foe: { type: 'Bear', kills: 1, ms: 16000 } },      // the sand town of Sunflower Lake
  sycorax: { place: 1016620, start: FARISH, act: route, pre: [[27, 32]], via: [[36, 32], [44, 32]], foe: { type: 'Coyote', kills: 1, ms: 12000 } },   // east along the road under the town, where the coyotes come down
  messina: { place: 1012202, start: FARISH, act: fight, foe: { type: 'Bear', kills: 2, ms: 20000 } },        // eleven bears in the honey woods: the finale
  desert: { place: 1012525, start: FARISH, act: fight, foe: { type: 'Spider', kills: 3, ms: 16000 } },         // Sunflower Lake's desert: spiders on the sand (the late fight that is not Bears, owner 2026-12-07)
  heath: { place: 1015211, start: FARISH, act: fight, weapon: 'Demonbane', foe: { type: 'Ogre', kills: 1, ms: 24000 } },   // The Blasted Heath: Ogres in the wood, fought with the flaming sword (Demonbane, heldFx fire); the weapon is put back after
};

export default (id) => {
  const s = STOPS[id];
  if (!s) throw new Error(`stop? one of: ${Object.keys(STOPS).join(', ')}`);
  return {
    folder: 'v09-towns',
    async setup(page) {
      await page.waitForSelector('.homestead canvas', { timeout: 60000 });
      await sleep(6000);
      await page.evaluate(() => document.querySelector('.modal-overlay .close-btn, .modal-overlay .modal-close')?.click());
      await sleep(500);
      await healUp(page);
      if (s.weapon) s.weaponBefore = await equipWeapon(page, s.weapon);
      if ((await whereAmI(page)).region !== "Titania's Bower") await teleport(page, 'Titania');
      await park(page);
      await zoomToScale(page, s.start);
      console.log(id, 'from', JSON.stringify(await whereAmI(page)), 'health', JSON.stringify(await health(page)));
    },
    async run(page, ctx) {
      const { mark } = ctx;
      const moved = await go(page, s.place, (ok) => { if (ok) mark('arrive'); });
      if (!moved) throw new Error(`did not arrive: ${s.place}`);
      await sleep(s.act ? 1200 : 2600);                    // a fight starts as soon as the fade is over: the enemies are already coming
      try {
        if (s.act === fight) await fight(page, ctx, s.foe); else if (s.act) await s.act(page, ctx, s); else await stroll(page, ctx, s);
      } finally {
        mark('end');
        await go(page, 'Titania');
        if (s.weapon && s.weaponBefore !== s.weapon) await equipWeapon(page, s.weaponBefore).catch((e) => console.log('  could not put the weapon back:', e.message));
        await sleep(2500);
        console.log('parked at', JSON.stringify(await whereAmI(page)), 'health after the take:', JSON.stringify(await health(page)));
      }
    },
  };
};
