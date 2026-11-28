#!/usr/bin/env node
// Manual run of the abandoned-account purge (utils/purgeAbandoned.js): named, below level 5, no
// email, never paid, inactive 7+ days. Their analytics are kept (analytics_purged_players).
//   node scripts/purge-abandoned.js            lists the candidates (dry run)
//   node scripts/purge-abandoned.js --apply    purges them and logs the count
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const { purgeAbandoned, PURGE_AFTER_DAYS, MIN_LEVEL_KEPT } = require('../utils/purgeAbandoned');
const { levelOf } = require('../utils/playerEconomy');

(async () => {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(process.env.MONGODB_URI);
  const result = await purgeAbandoned({ apply });
  for (const c of result.candidates) {
    console.log(`  ${c.username}  L${levelOf(c)}  created ${c.created?.toISOString?.().slice(0, 10)}  lastActive ${c.lastActive?.toISOString?.().slice(0, 10) || '-'}`);
  }
  console.log(apply ? `Purged ${result.count}.` : `${result.count} would be purged (below L${MIN_LEVEL_KEPT}, inactive ${PURGE_AFTER_DAYS}+ days). Re-run with --apply.`);
  await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });
