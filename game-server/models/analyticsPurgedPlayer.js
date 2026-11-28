// What the analytics dashboard still needs of a player who was purged for abandoning the game
// (utils/purgeAbandoned.js): the same field names as `players`, so the dashboard reads this
// collection beside `players` ($unionWith / a second find) for the FTUE funnel, Home Deed cohorts
// and source attribution. Never deleted. `_id` is the player's old id, so exclusion lists and
// analytics_activity / analytics_player rows still join on it.
const mongoose = require('mongoose');

const AnalyticsPurgedPlayerSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  username: String,
  named: Boolean,
  email: String,
  firsttimeuser: Boolean,
  ftuestep: Number,
  aspiration: mongoose.Schema.Types.Mixed,
  created: Date,
  createdAt: Date,
  lastActive: Date,
  language: String,
  settlementId: mongoose.Schema.Types.ObjectId,
  client_info: mongoose.Schema.Types.Mixed,
  xp: Number,
  moments: mongoose.Schema.Types.Mixed,
  ftueFeedback: mongoose.Schema.Types.Mixed,
  trophies: mongoose.Schema.Types.Mixed,
  hired_audrey: Boolean,      // a Farm Hand stood on their homestead when it was deleted
  purgedAt: { type: Date, default: Date.now, index: true },
  purgeReason: String,         // 'abandoned'
}, { collection: 'analytics_purged_players', versionKey: false, strict: false });

module.exports = mongoose.model('AnalyticsPurgedPlayer', AnalyticsPurgedPlayerSchema);
