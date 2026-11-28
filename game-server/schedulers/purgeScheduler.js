// Daily purges (production only, started from mainScheduler like every other scheduler; first run
// 10 minutes after boot, then every 24 h): unnamed silent accounts (utils/purgeUnnamed.js), then
// named accounts abandoned below level 5 (utils/purgeAbandoned.js).
const { purgeUnnamed } = require('../utils/purgeUnnamed');
const { purgeAbandoned } = require('../utils/purgeAbandoned');

const FIRST_RUN_MS = 10 * 60 * 1000;
const EVERY_MS = 24 * 60 * 60 * 1000;
let started = false;

function run() {
  purgeUnnamed({ apply: true })
    .catch((err) => console.error('❌ purgeScheduler (unnamed):', err?.message || err))
    .then(() => purgeAbandoned({ apply: true }))
    .catch((err) => console.error('❌ purgeScheduler (abandoned):', err?.message || err));
}

function start() {
  if (started) return;
  started = true;
  setTimeout(() => { run(); setInterval(run, EVERY_MS); }, FIRST_RUN_MS);
  console.log('🧹 purgeScheduler armed (unnamed silent accounts, abandoned accounts below level 5; daily)');
}

module.exports = { start };
