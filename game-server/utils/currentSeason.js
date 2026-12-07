/**
 * The current season type ('Spring' | 'Summer' | 'Fall' | 'Winter'), held in memory for code that
 * cannot wait on the database (playerEconomy's starter seeds). Read from the Frontier at boot
 * (server.js) and again, in the background, whenever the cached value is over a minute old; the
 * caller gets the last known value (null until the first read lands).
 */
const Frontier = require('../models/frontier');

const MAX_AGE_MS = 60 * 1000;
let seasonType = null;
let readAt = 0;
let reading = null;

function refreshSeason() {
  if (!reading) {
    reading = Frontier.findOne({}, 'seasons.seasonType').lean()
      .then((f) => { seasonType = f?.seasons?.seasonType || seasonType; readAt = Date.now(); })
      .catch((err) => console.error('currentSeason: read failed:', err.message))
      .finally(() => { reading = null; });
  }
  return reading;
}

function currentSeasonType() {
  if (Date.now() - readAt > MAX_AGE_MS) refreshSeason();
  return seasonType;
}

module.exports = { currentSeasonType, refreshSeason };
