#!/usr/bin/env node
// Manual run of the never-entered copy purge (utils/unenteredCopies.js, BL-33): Town and Valley
// copies that were made to be looked at (the large world's ring), never entered, and not looked at
// for 7+ days. Copies without the mark (entered, or older than the mark itself) are never listed.
//   node scripts/purge-unentered.js            lists what would go, per player (dry run)
//   node scripts/purge-unentered.js --apply    deletes them
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Grid = require('../models/grid');
const Player = require('../models/player');
const { purgeUnenteredCopies, PURGE_AFTER_DAYS } = require('../utils/unenteredCopies');

(async () => {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(process.env.MONGODB_URI);
  const marked = await Grid.countDocuments({ peekedAt: { $exists: true } });
  const result = await purgeUnenteredCopies({ apply });
  const byOwner = new Map();
  for (const g of result.candidates) byOwner.set(String(g.ownerId), (byOwner.get(String(g.ownerId)) || 0) + 1);
  const names = new Map((await Player.find({ _id: { $in: [...byOwner.keys()] } }, 'username').lean()).map((p) => [String(p._id), p.username]));
  for (const [ownerId, count] of [...byOwner].sort((a, b) => b[1] - a[1])) console.log(`  ${names.get(ownerId) || ownerId}  ${count}`);
  console.log(`${marked} cop${marked === 1 ? 'y is' : 'ies are'} marked never-entered in all.`);
  console.log(apply ? `Deleted ${result.count}.` : `${result.count} would be deleted (not looked at for ${PURGE_AFTER_DAYS}+ days). Re-run with --apply.`);
  await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });
