// Gem-spend ledger (analytics_gem_spend): one row per player save that left the player with fewer
// Gems than the request loaded (utils/gemSpendLog.js; owner 2026-12-05: "what did the $10 buyer
// spend 1,700 gems on?"). It answers where gems go: which action (`route`) and on what (`item`,
// read from the request when it names one). Written fire-and-forget after the save succeeds, so it
// never touches a game request. Durable like the purchases ledger: never deleted with the account.
const mongoose = require('mongoose');

const GemSpendSchema = new mongoose.Schema({
  playerId: { type: String, required: true, index: true },   // stringified player _id
  ts: { type: Date, default: Date.now, index: true },
  gems: { type: Number, required: true },                    // gems spent by this save (> 0)
  route: { type: String, default: null },                    // the request path, e.g. /api/action/buy-item
  item: { type: String, default: null },                     // what it was for, when the request says
  schema_version: { type: Number, default: 1 },
}, { collection: 'analytics_gem_spend', versionKey: false });

module.exports = mongoose.model('GemSpend', GemSpendSchema);
