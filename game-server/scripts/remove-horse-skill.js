#!/usr/bin/env node
// One-off (owner 2026-12-07): the Horse skill is gone (travel no longer needs it), so take it out
// of every player's skills. Run it AFTER the deploy that removed the client's Horse checks: the old
// client refuses travel to a player without a Horse. Back up first (scripts/backup.js).
//   node scripts/remove-horse-skill.js            counts the players holding it (dry run)
//   node scripts/remove-horse-skill.js --apply    removes it
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

(async () => {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(process.env.MONGODB_URI);
  const players = mongoose.connection.db.collection('players');
  const filter = { 'skills.type': 'Horse' };
  const count = await players.countDocuments(filter);
  if (!apply) {
    console.log(`${count} player(s) hold the Horse skill (dry run). Re-run with --apply.`);
  } else {
    const r = await players.updateMany(filter, { $pull: { skills: { type: 'Horse' } } });
    console.log(`Removed the Horse skill from ${r.modifiedCount} of ${count} player(s).`);
  }
  await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });
