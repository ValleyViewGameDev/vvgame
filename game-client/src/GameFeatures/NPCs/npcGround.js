/**
 * What ground an NPC may stand on (moved out of AllNPCsShared.js so the Spawner can ask it for
 * the enemy it is about to make, 2026-11-11).
 */
import { getMasterResources, getGlobalTuning } from '../../Utils/TuningManager';
import { npcCells, npcOnTile, npcSize } from '../../Utils/npcFootprint';

// Ground a player can walk on: the tile rows marked passable in resources.json (water is not).
// Built once, after the master resources load.
let footTiles = null;
function playerCanWalkOn(tileType) {
  if (!footTiles) {
    const rows = getMasterResources();
    if (!rows?.length) return false;
    footTiles = new Set(rows.filter((r) => r.category === 'tile' && r.passable).map((r) => r.type));
  }
  return footTiles.has(tileType);
}

/**
 * May this NPC stand on a tile of this type? Its own validon<tile> flag says yes; and an Enemy
 * (action 'attack') also goes wherever a player on foot can, so no tile is a safe spot to fight
 * from (BL-4: roads were). Ground that hurts (globalTuning.tileHazards: lava) stays its own call:
 * only an enemy flagged for it goes there (Demon, Dragon, Phoenix, Ghost). The validon flags
 * still decide where an enemy is PLACED (grid creation, the editor); this is only where it walks.
 * `npc` may be a live NPC or its resources.json row.
 */
export function npcCanStandOn(npc, tileType) {
  if (npc[`validon${tileType}`] === true) return true;
  if (npc.action !== 'attack') return false;
  const hazards = getGlobalTuning()?.tileHazards || { l: true };
  if (hazards[tileType]) return false;
  return playerCanWalkOn(tileType);
}

// An impassable resource stops a body; a door does not stop an NPC on a story errand (`passDoors`).
const resourceBlocks = (npc, res) => !!res && !res.passable && !(npc.passDoors && res.action === 'door');

/**
 * Does the whole body fit with its anchor at (x, y)? Every tile it would cover must be on the
 * grid, ground it may stand on, free of an impassable resource, of the player and of every other
 * NPC's body. `npc` may be a resources.json row (the Spawner, before the enemy exists).
 *
 * For ONE question (a step, a spot). It looks through the whole resource list and every NPC for
 * each tile of the body, so anything that asks about many tiles (a route, a flood) builds
 * npcFitter below instead: the same rules, the same answers (npcGround.test.js holds them equal).
 */
export function npcFitsAt(npc, x, y, tiles, resources, npcs, playerTile = null) {
  if (!tiles?.length) return false;
  for (const c of npcCells(npc, { x, y })) {
    if (c.x < 0 || c.y < 0 || c.y >= tiles.length || c.x >= tiles[0].length) return false;
    if (!npcCanStandOn(npc, tiles[c.y][c.x])) return false;
    const res = (resources || []).find((r) => r && r.x === c.x && r.y === c.y);
    if (resourceBlocks(npc, res)) return false;
    if (playerTile && Math.round(playerTile.x) === c.x && Math.round(playerTile.y) === c.y) return false;
    if (npcs && npcOnTile(npcs, c.x, c.y, npc.id ?? null)) return false;
  }
  return true;
}

/**
 * npcFitsAt for many questions about one moment: `(x, y) => boolean`, the answer npcFitsAt would
 * give with the same arguments. The resource list and the NPCs are read ONCE into a table of the
 * grid, so each question costs the tiles of the body and nothing more (owner 2026-12-05: a route
 * search that found no way asked about every tile an enemy could reach, each time against ~2,500
 * resources, about a quarter of a second for one enemy looking at a player in a boat).
 * It is a picture of now: build one per search and throw it away, never keep it across a step.
 */
const SEEN = 1, BLOCKED = 2, BODY = 4;
export function npcFitter(npc, tiles, resources, npcs, playerTile = null) {
  const rows = tiles?.length || 0;
  const cols = rows ? (tiles[0]?.length || 0) : 0;
  if (!rows || !cols) return () => false;
  const { w, h } = npcSize(npc);
  const table = new Uint8Array(rows * cols);
  const inGrid = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < cols && y < rows;

  // the FIRST resource listed on a tile is the one that counts, as npcFitsAt's `find` has it
  for (const res of resources || []) {
    if (!res || !inGrid(res.x, res.y)) continue;
    const i = res.y * cols + res.x;
    if (table[i] & SEEN) continue;
    table[i] |= SEEN;
    if (resourceBlocks(npc, res)) table[i] |= BLOCKED;
  }
  // every other NPC's whole body (spawners are passable: npcFootprint.npcOnTile)
  if (npcs) {
    const me = npc.id ?? null;
    for (const n of Array.isArray(npcs) ? npcs : Object.values(npcs)) {
      if (!n || n.id === me || n.action === 'spawn' || !n.position) continue;
      for (const c of npcCells(n)) if (inGrid(c.x, c.y)) table[c.y * cols + c.x] |= BODY;
    }
  }
  const px = playerTile ? Math.round(playerTile.x) : null;
  const py = playerTile ? Math.round(playerTile.y) : null;
  const ground = new Map(); // tile type -> may it stand there
  const standsOn = (type) => {
    let ok = ground.get(type);
    if (ok === undefined) { ok = npcCanStandOn(npc, type); ground.set(type, ok); }
    return ok;
  };

  return (x, y) => {
    const ax = Math.floor(x), ay = Math.floor(y);
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      const cx = ax + dx, cy = ay - dy;
      if (!(cx >= 0 && cy >= 0 && cy < rows && cx < cols)) return false;
      if (!standsOn(tiles[cy][cx])) return false;
      if (table[cy * cols + cx] & (BLOCKED | BODY)) return false;
      if (px === cx && py === cy) return false;
    }
    return true;
  };
}
