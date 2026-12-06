// Copies a player never entered (utils/unenteredCopies.js, BL-33). No database: the model's calls are stood in for.
// Run: node --test utils/unenteredCopies.test.js   (from game-server/)
const test = require('node:test');
const assert = require('node:assert/strict');
const Grid = require('../models/grid');
const Player = require('../models/player');
const { peekUpdate, notePeek, criteria, purgeUnenteredCopies, PURGE_AFTER_DAYS, PEEK_TOUCH_MS } = require('./unenteredCopies');

const now = new Date('2026-12-20T12:00:00Z');
const ago = (ms) => new Date(now.getTime() - ms);
const DAY = 24 * 60 * 60 * 1000;
const copy = (over = {}) => ({ _id: 'g1', gridType: 'valley1', ownerId: 'p1', isTemplate: false, ...over });

test('a copy made by a look is marked; a look at it later moves the mark on at most once a day', () => {
  assert.deepEqual(peekUpdate(copy(), { peek: true, created: true, now }), { $set: { peekedAt: now } });
  assert.equal(peekUpdate(copy({ peekedAt: ago(PEEK_TOUCH_MS - 1000) }), { peek: true, now }), null);
  assert.deepEqual(peekUpdate(copy({ peekedAt: ago(PEEK_TOUCH_MS + 1000) }), { peek: true, now }), { $set: { peekedAt: now } });
});

test('an entry clears the mark, and a copy without one is never given one by a look', () => {
  assert.deepEqual(peekUpdate(copy({ peekedAt: ago(3 * DAY) }), { peek: false, now }), { $unset: { peekedAt: 1 } });
  assert.equal(peekUpdate(copy(), { peek: false, now }), null);                 // entered before, entered again
  assert.equal(peekUpdate(copy(), { peek: false, created: true, now }), null);  // made by walking in: the player's from the start
  assert.equal(peekUpdate(copy(), { peek: true, now }), null);                  // an entered (or older) copy looked at: stays unmarked
});

test('only a player\'s Town or Valley copy is ever marked', () => {
  for (const g of [copy({ gridType: 'homestead' }), copy({ gridType: 'dungeon' }), copy({ isTemplate: true }), copy({ ownerId: null }), null]) {
    assert.equal(peekUpdate(g, { peek: true, created: true, now }), null);
  }
  assert.deepEqual(peekUpdate(copy({ gridType: 'town' }), { peek: true, created: true, now }), { $set: { peekedAt: now } });
  assert.deepEqual(peekUpdate(copy({ gridType: 'valley3' }), { peek: true, created: true, now }), { $set: { peekedAt: now } });
});

test('notePeek waits for an entry\'s write and survives a look\'s write failing', async (t) => {
  const calls = [];
  t.mock.method(Grid, 'updateOne', (filter, update) => {
    calls.push({ filter, update });
    return update.$set ? Promise.reject(new Error('down')) : new Promise((resolve) => setTimeout(() => { calls.push('written'); resolve({}); }, 10));
  });
  t.mock.method(console, 'error', () => {});
  await notePeek(copy({ peekedAt: ago(DAY) }), { peek: false, now });
  assert.equal(calls[calls.length - 1], 'written');                 // the entry's unset was awaited
  await notePeek(copy(), { peek: true, created: true, now });       // rejects in the background: not thrown
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(calls[0], { filter: { _id: 'g1' }, update: { $unset: { peekedAt: 1 } } });
});

test('the purge asks only for marked Town / Valley copies a week unlooked-at, and never deletes one a player stands in', async (t) => {
  const marked = [
    { _id: 'a', ownerId: 'p1', gridCoord: 1011, gridType: 'valley1', peekedAt: ago(8 * DAY) },
    { _id: 'b', ownerId: 'p1', gridCoord: 1012, gridType: 'town', peekedAt: ago(9 * DAY) },
  ];
  let asked = null, deleted = null;
  t.mock.method(Grid, 'find', (filter) => { asked = filter; return { lean: async () => marked }; });
  t.mock.method(Player, 'distinct', async () => ['b']);              // someone is standing in b, whatever its mark says
  t.mock.method(Grid, 'deleteMany', async (filter) => { deleted = filter; return { deletedCount: 1 }; });
  const lines = [];

  const dry = await purgeUnenteredCopies({ now, log: (s) => lines.push(s) });
  assert.equal(dry.applied, false);
  assert.deepEqual(dry.candidates.map((g) => g._id), ['a']);
  assert.equal(deleted, null);                                        // a dry run deletes nothing

  const c = criteria(now);
  assert.deepEqual(asked, c);
  assert.equal(c.peekedAt.$lt.getTime(), now.getTime() - PURGE_AFTER_DAYS * DAY);
  assert.deepEqual(c.ownerId, { $ne: null });
  assert.deepEqual(c.isTemplate, { $ne: true });
  for (const [type, wanted] of [['town', true], ['valley1', true], ['valley3', true], ['homestead', false], ['dungeon', false], ['township', false]]) assert.equal(c.gridType.test(type), wanted, type);

  const done = await purgeUnenteredCopies({ apply: true, now, log: (s) => lines.push(s) });
  assert.equal(done.count, 1);
  assert.deepEqual(deleted._id, { $in: ['a'] });
  assert.deepEqual(deleted.peekedAt, c.peekedAt);                     // the mark is tested again in the delete itself
});
