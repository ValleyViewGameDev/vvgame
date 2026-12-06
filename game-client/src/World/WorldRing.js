/**
 * WorldRing: the grids AROUND the one the player is in, kept in memory so the world can be drawn as
 * one continuous place (the continuous-world prototype, owner 2026-12-02; docs/seamless-world.md).
 *
 * The world stays grid-based: the player is in ONE grid (the centre), which is live as it always was
 * (its NPCs tick, its resources change). The ring is the up-to-8 cells around it. For each ring cell
 * that is a Town or a Valley on the world map this holds what it takes to DRAW it (ground, resources,
 * NPCs where they stood) and the server's bundle for it, so walking into it needs no round trip.
 * Homestead cells and reserved cells are not loaded: they stay the board's plain green, as before.
 * On a homestead (or in a dungeon, or with the switch off) there is no ring at all.
 *
 * Data comes from `POST /api/grid-prefetch`, the route the edge prefetch already uses: the same
 * payload `enter-grid` returns, the player not moved. NOTE it creates the player's copy of a cell on
 * first use, as walking into it would. The grid just left is adopted from the live stores at once
 * (`adoptLive`), so it does not blink out while its bundle is fetched again.
 *
 * This module is data only. PixiRendererWorldRing draws it; changePlayerLocation uses `bundleFor`
 * to cross without a fade and calls `setCentre` when the player lands.
 */
import axios from 'axios';
import API_BASE from '../config';
import { parseGridCoord, encodeGridCoord } from '../Utils/gridsVisitedUtils';
import { worldMapCell } from '../Utils/WorldMap';
import { enrichGridResources } from '../AppInit';
import { isSeamlessWorldOn } from './seamlessWorld';

export const GRID_TILES = 64;
const MAX_PARALLEL = 2;
const RETRY_MS = 30 * 1000;
// A loaded neighbour is good for an hour, then it is loaded again before it is used. The server
// deletes copies nobody enters (game-server/utils/unenteredCopies.js) only when no client has loaded
// them for days, and this is the client's half of that: it never crosses into a copy on the strength
// of a bundle it has held since yesterday.
const BUNDLE_MAX_AGE_MS = 60 * 60 * 1000;

const entries = new Map();   // gridCoord -> entry
const listeners = new Set();
let centre = null;           // { gridCoord, row, col } of the grid the player is in, or null: no ring
let ctx = { playerId: null, frontierId: undefined, masterResources: null };
let inflight = 0;
let generation = 0;          // bumped when the ring is dropped, so late answers are ignored

const globalCell = (gridCoord) => {
  const p = parseGridCoord(gridCoord);
  return p ? { row: p.settlementRow * 8 + p.gridRow, col: p.settlementCol * 8 + p.gridCol, p } : null;
};

/** The gridCoord `dr` rows and `dc` columns from `gridCoord` on the frontier, or null beyond it. */
export function shiftGridCoord(gridCoord, dr, dc) {
  const g = globalCell(gridCoord);
  if (!g) return null;
  const row = g.row + dr, col = g.col + dc;
  if (row < 0 || col < 0 || row > 63 || col > 63) return null;
  return encodeGridCoord({
    frontierTier: g.p.frontierTier, frontierIndex: g.p.frontierIndex,
    settlementRow: Math.floor(row / 8), settlementCol: Math.floor(col / 8), gridRow: row % 8, gridCol: col % 8,
  });
}

const isWorldType = (gridType) => gridType === 'town' || /^valley/.test(gridType || '');
const notify = () => listeners.forEach((cb) => { try { cb(); } catch (e) { console.error(e); } });

/** NPCs as the ring draws them: where each stood, nothing else. Takes the bundle's map or a live one. */
function npcList(npcs) {
  const map = npcs && typeof npcs === 'object' && 'npcs' in npcs ? npcs.npcs : npcs;
  return Object.values(map || {})
    .filter((n) => n && n.type && n.position && Number.isFinite(n.position.x) && Number.isFinite(n.position.y))
    .map((n) => ({ id: String(n.id), type: n.type, x: Math.round(n.position.x), y: Math.round(n.position.y) }));
}

function place(entry) {
  entry.dr = centre ? entry.row - centre.row : 0;
  entry.dc = centre ? entry.col - centre.col : 0;
}

function fetchNext() {
  if (!centre || !ctx.playerId || !ctx.masterResources?.length) return; // a bundle's resources are read against the master table
  for (const entry of entries.values()) {
    if (inflight >= MAX_PARALLEL) return;
    if (entry.fetching || entry.bundle) continue;
    if (entry.failedAt && (entry.refused || Date.now() - entry.failedAt < RETRY_MS)) continue;
    entry.fetching = true; inflight += 1;
    const started = generation;
    axios.post(`${API_BASE}/api/grid-prefetch`, { playerId: String(ctx.playerId), gridCoord: entry.gridCoord, frontierId: ctx.frontierId })
      .then((response) => {
        const grid = response.data?.grid;
        if (started !== generation || entries.get(entry.gridCoord) !== entry) return;
        if (!grid?._id || !Array.isArray(grid.tiles) || grid.tiles.length === 0 || !Array.isArray(grid.resources)) { entry.failedAt = Date.now(); return; }
        entry.bundle = { grid, ownerUsername: response.data.ownerUsername ?? null };
        entry.fetchedAt = Date.now();
        entry.failedAt = 0;
        // the server made this copy again since it was last loaded (a never-entered copy is deleted
        // after a week): what is drawn here is a grid that no longer exists, so it is drawn afresh
        const remade = !!entry.gridId && entry.gridId !== String(grid._id);
        entry.gridId = String(grid._id);
        // drawn from the live grid already (the one just left): keep that picture, it is the newer one
        if (!entry.ready || remade) {
          entry.tiles = grid.tiles;
          entry.resources = enrichGridResources(grid.resources, ctx.masterResources);
          entry.npcs = npcList(grid.NPCsInGrid);
          entry.ready = true;
          entry.version += 1;
        }
        notify();
      })
      .catch((error) => {
        const status = error?.response?.status;
        entry.failedAt = Date.now();
        entry.refused = status === 403 || status === 404;
        if (entry.refused) notify(); // it will never be drawn: the sides that face it are edges of the world now (fadeSides)
        if (!entry.refused) console.warn(`⚠️ [WORLD RING] gridCoord ${entry.gridCoord} failed:`, error?.response?.data || error.message);
      })
      .finally(() => { entry.fetching = false; inflight -= 1; fetchNext(); });
  }
}

/**
 * The player is in `gridCoord` (a `gridType` grid): lay the ring around it. Entries that are still in
 * the new ring are kept and re-placed; the rest are dropped; missing ones are fetched. With the switch
 * off, on a homestead, or anywhere without a place on the world map, the ring is emptied.
 * `opts`: { playerId, frontierId, masterResources }.
 */
export function setCentre(gridCoord, gridType, opts = {}) {
  ctx = { ...ctx, ...opts };
  const g = isSeamlessWorldOn() && isWorldType(gridType) ? globalCell(gridCoord) : null;
  if (!g) {
    if (centre || entries.size) {
      if (process.env.NODE_ENV !== 'production') console.log(`🌍 [WORLD RING] dropped (${entries.size} grids): ${!isSeamlessWorldOn() ? 'switch off' : `not a world grid (${gridType ?? 'none'})`}`);
      centre = null; entries.clear(); generation += 1; notify();
    }
    return;
  }
  const key = Number(gridCoord);
  if (centre && centre.gridCoord === key && entries.size) { fetchNext(); return; }
  centre = { gridCoord: key, row: g.row, col: g.col };
  const wanted = new Set();
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const coord = shiftGridCoord(key, dr, dc);
      if (coord == null) continue;
      const cell = worldMapCell(coord);
      if (cell !== 'T' && cell !== 'V') continue; // a homestead or a reserved cell: the plain green field
      wanted.add(coord);
      if (!entries.has(coord)) {
        const at = globalCell(coord);
        entries.set(coord, { gridCoord: coord, row: at.row, col: at.col, dr, dc, ready: false, tiles: null, resources: null, npcs: [], bundle: null, fetchedAt: 0, failedAt: 0, refused: false, fetching: false, version: 0 });
      }
    }
  }
  for (const coord of [...entries.keys()]) if (!wanted.has(coord)) entries.delete(coord);
  for (const entry of entries.values()) place(entry);
  notify();
  fetchNext();
}

/**
 * Keep drawing a grid the player is walking out of: its live tiles, resources and NPCs become its
 * ring entry (no bundle yet; `refresh` fetches one). Call BEFORE the stores are seeded with the next grid.
 * The arrays are kept by reference: they are the identity its sprites are handed back under.
 */
export function adoptLive(gridCoord, { tiles, resources, npcs, parts = null }) {
  const at = globalCell(gridCoord);
  if (!at || !isSeamlessWorldOn() || !Array.isArray(tiles) || !tiles.length) return;
  const key = Number(gridCoord);
  const old = entries.get(key);
  // `parts`: the live grid's own drawn sprites, handed over (liveDisplay.takeLive): the ring shows those, building nothing
  const entry = { gridCoord: key, row: at.row, col: at.col, dr: 0, dc: 0, ready: true, tiles, resources: resources || [], npcs: npcList(npcs), parts, bundle: null, fetchedAt: 0, failedAt: 0, refused: false, fetching: false, version: (old?.version || 0) + 1 };
  place(entry);
  entries.set(key, entry);
}

/** Fetch `gridCoord`'s bundle again (after the server has the state the player left it in). */
export function refresh(gridCoord) {
  const entry = entries.get(Number(gridCoord));
  if (!entry) return;
  entry.bundle = null; entry.failedAt = 0; entry.refused = false;
  fetchNext();
}

/** A bundle held too long is let go and loaded again (BUNDLE_MAX_AGE_MS); the entry stays, still drawn. */
function fresh(entry) {
  if (entry?.bundle && entry.fetchedAt && Date.now() - entry.fetchedAt > BUNDLE_MAX_AGE_MS) {
    entry.bundle = null;
    setTimeout(fetchNext, 0);
  }
  return entry;
}

/** The server bundle for a ring cell ({ grid, ownerUsername }), or null when it is not loaded. */
export function bundleFor(gridCoord) {
  const entry = fresh(entries.get(Number(gridCoord)));
  return entry && entry.bundle ? entry.bundle : null;
}

/** What is known about a ring cell (ready, tiles, resources, ...), or null when it is not in the ring. */
export function entryFor(gridCoord) { return fresh(entries.get(Number(gridCoord))) || null; }

export function getEntries() { return [...entries.values()].map(fresh); }

const SIDES = { N: [-1, 0], E: [0, 1], S: [1, 0], W: [0, -1] };
/**
 * Where the drawn world ends, so it can fade out there instead of stopping in a line (owner 2026-12-05;
 * Render/PixiRenderer/ringFade.js): [{ gridCoord, sides: ['N', ...] }] for the ring grids.
 * A side fades when nothing is drawn beyond it: it faces out of the nine, or a cell the ring does not
 * hold (a homestead's green, a reserved cell, beyond the frontier, a cell the server refused).
 * Only a VALLEY's side fades. A town keeps its hard edge, and so does the grid the player is in
 * (the fade is a band laid over the grid's own edge: it must never lie over ground being played on),
 * which is also why a homestead never fades: there is no ring round one.
 */
export function fadeSides() {
  if (!centre) return [];
  const drawn = new Set(['0,0']);
  for (const e of entries.values()) if (!e.refused) drawn.add(`${e.dr},${e.dc}`);
  const out = [];
  for (const e of entries.values()) {
    if (e.refused || worldMapCell(e.gridCoord) !== 'V') continue;
    const sides = Object.keys(SIDES).filter((side) => {
      const r = e.dr + SIDES[side][0], c = e.dc + SIDES[side][1];
      return Math.abs(r) > 1 || Math.abs(c) > 1 || !drawn.has(`${r},${c}`);
    });
    if (sides.length) out.push({ gridCoord: e.gridCoord, sides });
  }
  return out;
}

let display = null;
/** The renderer registers what it can do with the ring's picture: { prepare, place, take } (PixiRendererWorldRing). */
export function setDisplayHooks(hooks) { display = hooks || null; }
/** Resolves when every ring grid being drawn is whole and its art placed, or after `timeoutMs`. */
export function prepareDisplay(timeoutMs = 400) {
  if (!display) return Promise.resolve();
  return Promise.race([
    Promise.resolve().then(display.prepare).catch((e) => console.warn('⚠️ [WORLD RING] prepare failed:', e)),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
/** Make one ring grid's picture whole now (the player is stepping into it). Resolves true when it is. */
export function finishDisplay(gridCoord) {
  if (!display?.finish) return Promise.resolve(false);
  return Promise.resolve().then(() => display.finish(gridCoord)).catch((e) => { console.warn('⚠️ [WORLD RING] finish failed:', e); return false; });
}
/** Place and cull the ring for the next frame, now (a hand-over: the grid given to the ring is assembled). */
export function placeDisplay() { try { display?.place(); } catch (e) { console.warn('⚠️ [WORLD RING] place failed:', e); } }
/**
 * Take a ring grid's drawn sprites to make it the live grid ({ tiles, objects, fields } for
 * liveDisplay.giveLive), or null when it is not drawn whole yet. The ring's picture of it is gone after.
 */
export function takeDisplay(gridCoord) { try { return display ? display.take(gridCoord) : null; } catch (e) { console.warn('⚠️ [WORLD RING] take failed:', e); return null; } }
export function hasRing() { return !!centre; }
export function subscribe(cb) { listeners.add(cb); return () => listeners.delete(cb); }

const WorldRing = { setCentre, adoptLive, refresh, bundleFor, entryFor, getEntries, fadeSides, hasRing, subscribe, shiftGridCoord, setDisplayHooks, prepareDisplay, placeDisplay, takeDisplay, finishDisplay, GRID_TILES };
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') window.__worldRing = WorldRing;
export default WorldRing;
