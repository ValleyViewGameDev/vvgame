// V10 Town life, landscape (docs/social-video-plan.md): Oberon goes from character to character in
// his home Town, trades in their panels, talks, flirts, and makes an exchange at the Counting House.
// One take per stop, run in order (each starts where the last one ended):
//   CAPTURE_WIDE=1 node capture.js shot v10-town@falstaff   (then quickly, apothecary, portia, bank, leave)
// Every walk goes somewhere (owner rule), a conversation is staged on one row (standBeside), and
// the zoom changes on camera: out as a long walk begins, back in as he arrives.
// This PLAYS the account: the trades, the exchange and the relationship actions are real. Wooing
// (Flatter, Kiss) is the owner's brief for this video (2026-12-07); never Propose, End Marriage,
// Tease, Taunt or Insult.
import { sleep, clickTile, npcs, zoomToScale, closePanel, park, whereAmI, myTile, arrive, standBeside } from './lib.js';

const CLOSE = 1;
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

const STOPS = {
  falstaff: { who: 'Falstaff', pre: [[31, 24], [31, 19], [19, 19]], trade: 'Feverfew', actions: ['Joke', 'Talk'] },   // the inn yard: Port for Feverfew, then a joke
  quickly: { who: 'Mistress Quickly', pre: process.env.FROM_GATE ? [[31, 44], [31, 35], [31, 26], [31, 19], [19, 19], [6, 19]] : null, actions: ['Hug', 'Compliment', 'Talk'] },   // a little wooing (Flatter is refused: she loves Falstaff)
  apothecary: { who: 'Apothecary', trade: 'Potion A', actions: ['Talk'] },                        // the garden: herbs and milk for a potion, and a chat
  portia: { who: 'Portia', actions: ['Kiss', 'Hug'] },                                            // his wife, on the square
  bank: { station: { type: 'Bank', stand: [40, 41], tap: [39, 39] } },                            // the Counting House
  // out the east door by the Counting House, up the long green under the castle wall and through the
  // castle yard to Juliet's garden (the camera goes all the way out for the trek), a Portrait for
  // tulips and a talk, then on across her garden as the camera pulls back over the Town
  juliet: { who: 'Juliet', pre: process.env.FROM_WEST ? [[19, 19], [31, 19], [31, 28], [31, 37], [31, 43], [40, 41]] : null, trek: [[44, 43], [44, 27], [44, 13], [53, 12]], trade: 'Tulip', actions: ['Talk'], finale: true },
  leave: { via: [[31, 43], [31, 52]] },                                                           // down the main road to the south gate, pulling back over the Town
};

async function walkTo(page, x, y, ms = 9000) {
  for (let i = 0; i < 3; i++) { await clickTile(page, x, y); if (await arrive(page, x, y, ms)) return true; }
  return false;
}

/** Out one zoom level as a long walk begins; the returned function waits for the player to come
 *  within four tiles of `target()` and pushes back in. A short walk stays close. */
async function zoomForWalk(page, mark, target) {
  const far = cheb(await myTile(page), await target()) > 7;
  if (!far) return async () => undefined;
  await page.keyboard.press('-'); mark('out');
  await sleep(700);
  let done = false;
  const watch = (async () => {
    while (!done) { if (cheb(await myTile(page), await target()) <= 4) break; await sleep(100); }
    await page.keyboard.press('='); mark('in');
  })();
  return async () => { done = true; await watch; };
}

async function openPanel(page, who) {
  for (const dy of [-20, 0, 8]) {
    const [m] = await npcs(page, `n.type === ${JSON.stringify(who)}`);
    await clickTile(page, m.x, m.y, dy);
    try { await page.waitForSelector('.panel-container', { timeout: 6000 }); } catch { continue; }
    await sleep(300);
    const title = await page.evaluate(() => document.querySelector('.panel-container .panel-title')?.innerText.trim());
    if (title === who) return true;
    console.log('  wrong panel:', title);
    await closePanel(page); await sleep(900);
  }
  return false;
}

async function visit(page, { mark }, s) {
  const target = async () => { const [n] = await npcs(page, `n.type === ${JSON.stringify(s.who)}`); return { x: Math.floor(n.x), y: Math.floor(n.y) }; };
  mark('go');
  await closePanel(page);
  let arrived = async () => undefined;
  if (s.trek) {
    // a trek: out to the widest view as he sets off, the waypoints one tap each, then in two steps as he arrives
    await clickTile(page, s.trek[0][0], s.trek[0][1]);
    await sleep(350); await page.keyboard.press('-'); mark('out');
    await sleep(900); await page.keyboard.press('-'); mark('far');
    for (const [x, y] of s.trek) { if (!(await walkTo(page, x, y, 12000))) throw new Error(`did not reach ${x},${y}: at ${JSON.stringify(await myTile(page))}`); }
    mark('near');
    let done = false;
    const watch = (async () => {
      for (const within of [7, 3]) { while (!done) { if (cheb(await myTile(page), await target()) <= within) break; await sleep(80); } await page.keyboard.press('='); mark(`in${within}`); await sleep(500); }
    })();
    arrived = async () => { done = true; await watch; };
  } else arrived = await zoomForWalk(page, mark, target);
  const at = await standBeside(page, s.who, { ms: 25000 });
  await arrived();
  if (!at) throw new Error(`could not stand beside ${s.who}: at ${JSON.stringify(await myTile(page))}`);
  mark('beside');
  await sleep(500);
  if (!(await openPanel(page, s.who))) throw new Error(`${s.who}'s panel did not open`);
  mark('panel');
  await park(page);
  await sleep(1500);
  if (s.trade) {
    const offer = page.locator('.panel-container .trader-offer-wrap').filter({ hasText: s.trade }).first().locator('.resource-button');
    const cls = await offer.getAttribute('class').catch(() => null);
    console.log('  offer', s.trade, cls);
    if (cls && !/disabled/.test(cls)) { await offer.scrollIntoViewIfNeeded(); await sleep(400); await offer.click(); mark('trade'); await park(page); await sleep(2200); }
  }
  const offered = await page.evaluate(() => [...document.querySelectorAll('.panel-container .relationship-actions .btn-basic')].map((b) => b.innerText.trim()));
  const action = s.actions.find((a) => offered.includes(a));
  console.log(' ', s.who, 'offers:', offered.join(', '), '-> picked', action);
  if (action) {
    const btn = page.locator('.panel-container .relationship-actions').getByText(action, { exact: true });
    await btn.scrollIntoViewIfNeeded(); await sleep(400);
    await btn.click();
    mark('act');
    await park(page);
    await sleep(7000);
  }
  mark('done');
  if (s.finale) {
    // on across the garden, away from where he came in, as the camera pulls back over the Town
    const me = await myTile(page);
    await closePanel(page); await sleep(500);
    mark('on');
    await clickTile(page, me.x < 53 ? 58 : 47, 9);
    await sleep(500); await page.keyboard.press('-'); mark('pull');
    await sleep(1100); await page.keyboard.press('-'); mark('pull2');
    await sleep(3200);
    mark('pulled');
  }
}

async function station(page, { mark }, s) {
  const { stand, tap } = s.station;
  mark('go');
  await closePanel(page);
  const arrived = await zoomForWalk(page, mark, async () => ({ x: stand[0], y: stand[1] }));
  const ok = await walkTo(page, stand[0], stand[1]);
  await arrived();
  if (!ok) throw new Error(`did not reach ${stand}: at ${JSON.stringify(await myTile(page))}`);
  mark('beside');
  await sleep(400);
  await clickTile(page, tap[0], tap[1]);
  await page.waitForSelector('.panel-container [data-bank-slot]', { timeout: 15000 });
  mark('panel');
  await park(page);
  await sleep(1600);
  const offers = await page.evaluate(() => [...document.querySelectorAll('.panel-container [data-bank-slot]')].map((c) => ({ slot: c.dataset.bankSlot, text: c.innerText.replace(/\s+/g, ' ').trim(), off: c.querySelector('.resource-button')?.classList.contains('disabled') })));
  console.log('  offers', JSON.stringify(offers));
  const pick = offers.find((o) => !o.off);
  if (pick) {
    const btn = page.locator(`.panel-container [data-bank-slot="${pick.slot}"] .resource-button`);
    await btn.scrollIntoViewIfNeeded(); await sleep(400);
    await btn.click(); mark('sell');
    await park(page);
    await sleep(3000);
  }
  mark('done');
}

async function leave(page, { mark }, s) {
  mark('go');
  await closePanel(page);
  for (const [i, [x, y]] of s.via.entries()) {
    await clickTile(page, x, y);
    if (i === 0) { await sleep(500); await page.keyboard.press('-'); mark('out'); }
    if (i === 1) { await sleep(700); await page.keyboard.press('-'); mark('far'); }
    await arrive(page, x, y, 9000);
  }
  await sleep(1500);
  mark('done');
}

function shot(name) {
  const s = STOPS[name];
  return {
    folder: 'v10-town',
    async setup(page) {
      await page.waitForSelector('.homestead canvas', { timeout: 60000 });
      await sleep(6000);
      const at = await whereAmI(page);
      if (at.gtype !== 'town') throw new Error(`the player is on a ${at.gtype} grid: go to the Town first (node capture.js shot town-scout)`);
      await zoomToScale(page, 25 / 45);
      for (const [x, y] of s.pre || []) if (!(await walkTo(page, x, y, 15000))) throw new Error(`did not reach ${x},${y}`);
      await zoomToScale(page, CLOSE);
      await park(page);
      await sleep(600);
    },
    async run(page, ctx) {
      await (s.who ? visit : s.station ? station : leave)(page, ctx, s);
      await sleep(400);
      ctx.mark('end');
      console.log('  at', JSON.stringify(await myTile(page)));
    },
  };
}

export default (variant) => { if (!STOPS[variant]) throw new Error(`v10-town@<${Object.keys(STOPS).join('|')}>`); return shot(variant); };
