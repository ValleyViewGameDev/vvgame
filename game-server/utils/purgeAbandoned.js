/**
 * Purge of named accounts that abandoned the game early (owner 2026-11-28). The sibling of
 * utils/purgeUnnamed.js (which only takes accounts that never signed the Home Deed).
 *
 * Candidates: named (signed the Home Deed), below level 5, no email, never paid (no purchase with
 * amountCents > 0), not active for PURGE_AFTER_DAYS, and not a developer or test account. An email
 * or any payment protects an account for good.
 *
 * Each purge: the player's analytics fields are kept in analytics_purged_players (the dashboard
 * reads them beside `players`, so the FTUE funnel, Home Deed cohorts and source attribution do not
 * lose them; analytics_activity / analytics_player rows are never touched), their homestead slot is
 * freed for the next newcomer, and the player, their homestead and their per-player copies are
 * deleted. Each run logs its count to analytics_purge with criteria.kind 'abandoned'.
 *
 * Used by schedulers/purgeScheduler.js (daily, production) and scripts/purge-abandoned.js (manual,
 * dry run by default).
 */
const Player = require('../models/player');
const Grid = require('../models/grid');
const Settlement = require('../models/settlement');
const Purchase = require('../models/purchase');
const AnalyticsPurge = require('../models/analyticsPurge');
const AnalyticsPurgedPlayer = require('../models/analyticsPurgedPlayer');
const { levelOf } = require('./playerEconomy');
const { isDeveloper, isTestAccount } = require('./developerHelpers');

const PURGE_AFTER_DAYS = 7;
const MIN_LEVEL_KEPT = 5; // level 5 or more is never purged
// Accounts the owner keeps whatever the rule says (not test accounts: those leave the dashboard)
const KEEP_USERNAMES = new Set(['PotatoShell']); // owner 2026-11-28

// What the dashboard reads of a player (tools/analytics/server.js), kept in the tombstone
const KEPT_FIELDS = 'username named email firsttimeuser ftuestep aspiration created createdAt lastActive language settlementId client_info xp moments ftueFeedback trophies';

function criteria(now = new Date()) {
  const before = new Date(now.getTime() - PURGE_AFTER_DAYS * 24 * 60 * 60 * 1000);
  return {
    named: { $ne: false },
    $and: [
      { $or: [{ email: null }, { email: { $exists: false } }, { email: '' }] },
      { $or: [{ lastActive: { $lt: before } }, { lastActive: null, created: { $lt: before } }] },
    ],
  };
}

async function findAbandonedCandidates(now = new Date()) {
  const rows = await Player.find(criteria(now), `${KEPT_FIELDS} gridId`).lean();
  const young = rows.filter((p) => levelOf(p) < MIN_LEVEL_KEPT && !isDeveloper(p.username) && !isTestAccount(p.username) && !KEEP_USERNAMES.has(p.username));
  if (!young.length) return [];
  const payers = new Set((await Purchase.distinct('playerId', {
    playerId: { $in: young.map((p) => p._id) }, amountCents: { $gt: 0 },
  })).map(String));
  return young.filter((p) => !payers.has(String(p._id)));
}

/** A Farm Hand on the homestead: the dashboard's "Hired Audrey" step, which dies with the grid. */
async function hiredAudrey(gridId) {
  if (!gridId) return false;
  const g = await Grid.findById(gridId, 'NPCsInGrid').lean();
  const npcs = g?.NPCsInGrid ? Object.values(g.NPCsInGrid) : [];
  return npcs.some((n) => n && n.type === 'Farm Hand');
}

/** Free the settlement cell that holds this homestead (the slot goes back to the pool). */
async function freeHomesteadSlot(player) {
  if (!player.gridId) return;
  const settlement = player.settlementId ? await Settlement.findById(player.settlementId) : null;
  const tryFree = (s) => {
    let freed = false;
    for (const row of s?.grids || []) for (const cell of row || []) {
      if (cell?.gridId && String(cell.gridId) === String(player.gridId)) { cell.gridId = null; cell.available = true; freed = true; }
    }
    return freed;
  };
  let target = tryFree(settlement) ? settlement : null;
  if (!target) { // the settlement on the player was stale: search the rest
    for (const s of await Settlement.find({ 'grids.gridId': player.gridId })) if (tryFree(s)) { target = s; break; }
  }
  if (!target) return;
  target.markModified('grids');
  target.population = Math.max((target.population || 1) - 1, 0);
  await target.save();
}

// apply=false lists; apply=true keeps each tombstone, frees the slot and deletes the player and grids.
async function purgeAbandoned({ apply = false, now = new Date(), log = console.log } = {}) {
  const candidates = await findAbandonedCandidates(now);
  log(`🧹 purgeAbandoned: ${candidates.length} named account(s) below level ${MIN_LEVEL_KEPT}, no email, never paid, inactive ${PURGE_AFTER_DAYS}+ days${apply ? '' : ' (dry run)'}`);
  if (!apply) return { count: candidates.length, candidates, applied: false };

  let deleted = 0, grids = 0;
  for (const p of candidates) {
    try {
      const { _id, gridId, ...kept } = p;
      await AnalyticsPurgedPlayer.updateOne(
        { _id },
        { $set: { ...kept, hired_audrey: await hiredAudrey(gridId), purgedAt: now, purgeReason: 'abandoned' } },
        { upsert: true },
      );
      await freeHomesteadSlot(p);
      const g = await Grid.deleteMany({ $or: [{ _id: gridId || null }, { ownerId: _id, isTemplate: { $ne: true } }] });
      const r = await Player.deleteOne({ _id });
      grids += g.deletedCount || 0;
      deleted += r.deletedCount || 0;
    } catch (err) {
      log(`❌ purgeAbandoned: ${p.username} (${p._id}) failed: ${err.message}`);
    }
  }
  await AnalyticsPurge.create({
    day: now.toISOString().slice(0, 10), ts: now, count: deleted,
    criteria: { kind: 'abandoned', days: PURGE_AFTER_DAYS, belowLevel: MIN_LEVEL_KEPT, noEmail: true, neverPaid: true },
  });
  log(`🧹 purgeAbandoned: deleted ${deleted} player(s) and ${grids} grid(s); their analytics are kept`);
  return { count: deleted, candidates, applied: true };
}

module.exports = { purgeAbandoned, findAbandonedCandidates, PURGE_AFTER_DAYS, MIN_LEVEL_KEPT };
