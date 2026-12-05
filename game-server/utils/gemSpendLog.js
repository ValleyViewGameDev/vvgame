/**
 * Gem-spend logging (owner 2026-12-05), at the one place every gem spend meets: saving a Player.
 *
 * Gems are spent by many routes (buying with gems, speed-ups, avatar parts, magic slots, revive,
 * stall slots...). Rather than tag each one, the Player model remembers how many Gems a document
 * held when it was LOADED (post 'init') and, after a successful save, records any drop as a spend
 * in analytics_gem_spend (models/gemSpend.js), labelled with the request that caused it.
 *
 * The request is known through AsyncLocalStorage: `requestContext` (mounted in server.js after the
 * JSON parser) keeps { route, item } for the life of each request. `item` is the first of the
 * usual body fields naming a thing (recipe.type, then ITEM_FIELDS: recipeType, itemType, skillType, ...).
 *
 * Fire-and-forget and never throwing: a logging failure never touches the game request. Writes
 * that bypass doc.save() (updateOne / findByIdAndUpdate with $inc on Gem) are not seen; none
 * spend gems today. A gain is ignored; a drop with no request (a scheduler) logs route null.
 */
const { AsyncLocalStorage } = require('async_hooks');

const store = new AsyncLocalStorage();

const ITEM_FIELDS = ['recipeType', 'itemType', 'skillType', 'cropType', 'resourceType', 'partId', 'type', 'item', 'skill', 'gives'];
function itemOf(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.recipe && typeof body.recipe === 'object' && body.recipe.type) return String(body.recipe.type).slice(0, 80);
  for (const f of ITEM_FIELDS) if (typeof body[f] === 'string' && body[f]) return body[f].slice(0, 80);
  return null;
}

function requestContext(req, res, next) {
  store.run({ route: req.path || req.originalUrl || null, item: itemOf(req.body) }, next);
}

const gemsHeld = (doc) => ['inventory', 'backpack'].reduce((sum, key) => sum
  + (Array.isArray(doc[key]) ? doc[key].filter((i) => i && i.type === 'Gem').reduce((s, i) => s + (Number(i.quantity) || 0), 0) : 0), 0);

/** Wire the hooks onto the Player schema (models/player.js, before the model is compiled). */
function attachGemSpendHooks(schema) {
  schema.post('init', function rememberGems() { this.$locals.gemsAtLoad = gemsHeld(this); });
  schema.post('save', function logGemSpend(doc) {
    try {
      const before = doc.$locals.gemsAtLoad;
      const now = gemsHeld(doc);
      doc.$locals.gemsAtLoad = now; // a second save of the same doc counts from here
      if (typeof before !== 'number' || !(now < before)) return;
      const ctx = store.getStore() || {};
      const GemSpend = require('../models/gemSpend');
      GemSpend.create({ playerId: String(doc._id), gems: before - now, route: ctx.route || null, item: ctx.item || null }).catch(() => {});
    } catch (_) { /* never touch the save */ }
  });
}

module.exports = { requestContext, attachGemSpendHooks, itemOf };
