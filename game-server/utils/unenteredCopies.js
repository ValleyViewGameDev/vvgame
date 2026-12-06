/**
 * Copies a player never entered (backlog BL-33, owner 2026-12-06).
 *
 * "Render large world" (docs/seamless-world.md) draws the Town and Valley grids around the one a
 * player stands in, and loading one CREATES the player's copy of it (`/grid-prefetch` ->
 * gridResolver.resolveCellGrid). So a player owns a border of copies they never walked into, about
 * 70 KB each. This keeps that border from growing for ever.
 *
 * One field on the Grid, `peekedAt`:
 *   set    = this copy was made to be LOOKED AT and nobody has entered it; the date is the last time
 *            the player's client loaded it (moved on at most once a PEEK_TOUCH_MS, so a neighbour a
 *            player keeps walking past stays, and each look is not a write);
 *   absent = a copy the player has entered (by any route: enter-grid, a Snug, a developer's
 *            teleport), or one made before this existed. Never deleted here.
 * The rule is deliberately one-sided: only a copy that carries the mark can be deleted, so a copy
 * without it (every copy that existed on 2026-12-06, whatever its history) is kept.
 *
 * The daily purge (schedulers/purgeScheduler.js; scripts/purge-unentered.js by hand) deletes marked
 * Town and Valley copies not looked at for PURGE_AFTER_DAYS. Nothing of the player's is lost: they
 * never stood in it. The next look makes a fresh copy from the template.
 *
 * Why a client cannot be holding a copy that is deleted under it: a client that has the copy in
 * its ring loaded it, which moved `peekedAt` to within PEEK_TOUCH_MS of that load; the client drops
 * a loaded neighbour after an hour (World/WorldRing.js BUNDLE_MAX_AGE_MS) and loads it again. So a
 * copy old enough to delete has not been loaded by anyone for about six days.
 */
const Grid = require('../models/grid');
const Player = require('../models/player');

const PURGE_AFTER_DAYS = 7;
const PEEK_TOUCH_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const isCopyType = (gridType) => gridType === 'town' || /^valley/.test(gridType || '');

/**
 * What to write to a copy's `peekedAt` when it is resolved. Pure.
 *   peek    : it was resolved to be looked at (`/grid-prefetch`), not entered
 *   created : this call made it
 * Returns null (nothing to write), { $set: { peekedAt } } or { $unset: { peekedAt: 1 } }.
 */
function peekUpdate(grid, { peek = false, created = false, now = new Date() } = {}) {
  if (!grid || !isCopyType(grid.gridType) || !grid.ownerId || grid.isTemplate) return null;
  const marked = grid.peekedAt != null;
  if (!peek) return marked ? { $unset: { peekedAt: 1 } } : null;                 // entered: the player's for good
  if (created) return { $set: { peekedAt: now } };                                // made for looking at
  if (marked && now - new Date(grid.peekedAt) >= PEEK_TOUCH_MS) return { $set: { peekedAt: now } }; // still being looked at
  return null; // an entered copy looked at again, or a mark that is recent enough
}

/** Apply `peekUpdate` to the copy just resolved. An entry is awaited (it protects the copy); a look is best effort. */
async function notePeek(grid, opts) {
  const update = peekUpdate(grid, opts);
  if (!update) return;
  const write = Grid.updateOne({ _id: grid._id }, update);
  if (update.$unset) await write;
  else write.catch((err) => console.error('⚠️ unenteredCopies: could not mark', String(grid._id), err?.message || err));
}

/** The copies the purge may delete: marked, a Town or Valley copy with an owner, not looked at since `before`. */
function criteria(now = new Date()) {
  return {
    peekedAt: { $lt: new Date(now.getTime() - PURGE_AFTER_DAYS * DAY_MS) },
    ownerId: { $ne: null },
    isTemplate: { $ne: true },
    gridType: /^(town$|valley)/,
  };
}

// apply=false lists; apply=true deletes. Returns { count, candidates: [{ _id, ownerId, gridCoord, gridType, peekedAt }], applied }.
async function purgeUnenteredCopies({ apply = false, now = new Date(), log = console.log } = {}) {
  const found = await Grid.find(criteria(now), 'ownerId gridCoord gridType peekedAt').lean();
  // belt and braces: never a grid some player is standing in, whatever its mark says
  const occupied = new Set((await Player.distinct('location.g', { 'location.g': { $in: found.map((g) => g._id) } })).map(String));
  const candidates = found.filter((g) => !occupied.has(String(g._id)));
  if (occupied.size) log(`⚠️ purgeUnenteredCopies: ${occupied.size} marked cop${occupied.size === 1 ? 'y has' : 'ies have'} a player standing in ${occupied.size === 1 ? 'it' : 'them'}; kept`);
  log(`🧹 purgeUnenteredCopies: ${candidates.length} Town / Valley cop${candidates.length === 1 ? 'y' : 'ies'} never entered and not looked at for ${PURGE_AFTER_DAYS}+ days${apply ? '' : ' (dry run)'}`);
  if (!apply || !candidates.length) return { count: apply ? 0 : candidates.length, candidates, applied: apply };
  // the same test again in the delete itself: a copy entered since the list was read has lost its mark
  const result = await Grid.deleteMany({ ...criteria(now), _id: { $in: candidates.map((g) => g._id) } });
  log(`🧹 purgeUnenteredCopies: deleted ${result.deletedCount || 0} cop${result.deletedCount === 1 ? 'y' : 'ies'}`);
  return { count: result.deletedCount || 0, candidates, applied: true };
}

module.exports = { peekUpdate, notePeek, criteria, purgeUnenteredCopies, isCopyType, PURGE_AFTER_DAYS, PEEK_TOUCH_MS };
