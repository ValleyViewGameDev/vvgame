/**
 * One writer per grid at a time (2026-10-10).
 *
 * A grid's resources are ONE Mixed array, and every route that changes a grid loads the whole
 * document and saves the whole array back. Two requests on the same grid at once (a craft
 * started while a Farm Hand replants, a doober collected while an animal is harvested) could
 * each load the old array, and the later save silently undid the earlier one: e.g. a crafting
 * slot the client saw empty stayed full on the server ("all slots are full" until a refresh).
 *
 * This Express middleware queues every WRITE request (POST/PUT/PATCH/DELETE) that names a
 * grid, per grid id, through the same per-key queue update-grid already used (../queue.js):
 * the next request on that grid starts only when the previous one has answered (or closed).
 * Reads are never queued. The game server is ONE Node process, so an in-process queue is
 * enough; a second instance would need a database-side guard instead.
 *
 * update-grid answers 202 at once and does its work in a task queued on the same key, so that
 * task runs after the request that queued it and before the next grid write.
 * A request that never answers releases the grid after LOCK_TIMEOUT_MS so one hung request
 * cannot freeze a grid.
 */
const { enqueueByKey } = require('../queue');

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOCK_TIMEOUT_MS = 20000;
// Routes that carry the grid id in the URL, not the body (req.params is not parsed yet here)
const GRID_IN_PATH = /\/(update-grid|update-tile|plant-new-trees|make-it-snow|melt-the-snow|delete-dungeon)\/([0-9a-fA-F]{24})(?:[/?]|$)/;

function gridIdOf(req) {
  const fromBody = req.body && (req.body.gridId || req.body.GridId || req.body.fromGridId);
  if (fromBody && typeof fromBody === 'string') return fromBody;
  if (req.query && typeof req.query.gridId === 'string') return req.query.gridId;
  const m = GRID_IN_PATH.exec(req.originalUrl || req.url || '');
  return m ? m[2] : null;
}

function gridWriteLock(req, res, next) {
  if (!WRITE_METHODS.has(req.method)) return next();
  const gridId = gridIdOf(req);
  if (!gridId) return next();

  // A request whose client went away WHILE IT WAITED (a page reload or a hot reload drops every
  // request in flight) never fires 'finish' or 'close' again once its turn comes: it held the grid
  // for the whole LOCK_TIMEOUT_MS, each of them in turn, and everything behind it waited. With a
  // few NPC saves in flight at a reload that froze the grid's writes for minutes, and the reloaded
  // page's own saves, queued behind them, used up the browser's six connections so nothing else
  // was answered either (owner 2026-12-05). So the close is noted from the start, and a request
  // that is already gone when its turn comes is skipped: nobody is waiting for it.
  const gone = watchClosed(req, res);

  // Same key as update-grid's own queued task (the bare grid id), so the two share one line
  enqueueByKey(String(gridId), () => new Promise((release) => {
    if (gone()) {
      console.warn(`⏭️ gridWriteLock: ${req.method} ${req.originalUrl} for grid ${gridId} was abandoned by its client while it waited; skipped`);
      return release();
    }
    let released = false;
    const done = () => {
      if (released) return;
      released = true;
      clearTimeout(timer);
      release();
    };
    const timer = setTimeout(() => {
      console.warn(`⏱️ gridWriteLock: ${req.method} ${req.originalUrl} held grid ${gridId} for ${LOCK_TIMEOUT_MS} ms; releasing`);
      done();
    }, LOCK_TIMEOUT_MS);
    res.on('finish', done);
    res.on('close', done);
    next();
  }));
}

/**
 * Note from now on whether the client of this request has gone away before it was answered.
 * Returns a function that says so. Shared with playerWriteLock.js.
 */
function watchClosed(req, res) {
  let closed = false;
  res.on('close', () => { if (!res.writableEnded) closed = true; });
  return () => closed || (res.destroyed && !res.writableEnded) || !!(req.socket && req.socket.destroyed);
}

module.exports = { gridWriteLock, gridIdOf, watchClosed };
