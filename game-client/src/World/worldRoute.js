/**
 * worldRoute: a walk planned across the grids drawn around the player's (the seamless world,
 * docs/seamless-world.md; owner 2026-12-05: "route-plan across the 9 visible grids").
 *
 * A tap used to be routed inside the live grid only: a tap into the next grid walked to the nearest
 * edge tile, stepped across wherever that happened to be, and planned again from there. So it stopped
 * at a river whose bridge was three tiles along, and never went round by another grid.
 *
 * Here the live grid and the ring grids are ONE board for the search. Tiles are in the live grid's own
 * numbers, so the grid to the west is x = -64..-1 and the one to the south-east is x, y = 64..127: what
 * the renderer's taps already report, and what a step off the edge already means to PlayerMovement.
 * The route is a list of such tiles. PlayerMovement walks it; each step that leaves 0..63 is a seamless
 * crossing, after which the world's origin has moved a grid and what is left of the route is moved with
 * it (`rebase`).
 *
 * Pure: no stores, no ring. PlayerMovement gathers the grids and calls this.
 */
import { buildPassability } from '../Utils/Pathfinding';

export const GRID = 64;
/** The live grid and the eight around it, in the live grid's numbers. A hopeless search may visit all of it. */
export const WORLD_AREA = { x0: -GRID, y0: -GRID, w: 3 * GRID, h: 3 * GRID, maxExpansions: 3 * GRID * 3 * GRID + 1, stepOk: noCornerHop };

/** Which grid a tile is in, counted from the live one: -1, 0 or 1 (and beyond). */
export const gridOf = (v) => Math.floor(v / GRID);
export const offGrid = (t) => !!t && (t.x < 0 || t.y < 0 || t.x >= GRID || t.y >= GRID);

/**
 * A step may not change its grid row AND its grid column at once: a crossing is by one side (a step
 * off the east edge lands in the grid to the east, PlayerMovement.isValidMove), so a diagonal step over
 * the corner where four grids meet would land in a grid the route did not mean. It goes round in two.
 */
export function noCornerHop(x, y, nx, ny) {
  return gridOf(x) === gridOf(nx) || gridOf(y) === gridOf(ny);
}

/** The crossing a step onto `tile` makes, as grids east (dc) and south (dr); null for a step inside the live grid. */
export function crossingOf(tile) {
  if (!offGrid(tile)) return null;
  const dc = tile.x < 0 ? -1 : tile.x >= GRID ? 1 : 0; // east and west first, as isValidMove decides it
  return { dc, dr: dc ? 0 : (tile.y < 0 ? -1 : 1) };
}

/** Tiles after a crossing of (dc, dr): the same places, in the numbers of the grid now lived in. */
export const rebase = (tiles, dc, dr) => (tiles || []).map((t) => ({ x: t.x - dc * GRID, y: t.y - dr * GRID }));

/** A ring grid's NPCs (WorldRing: { id, type, x, y }, where each stood) as the passability test reads them. */
export function ringNpcs(npcs, masterResources) {
  const rows = new Map();
  const rowOf = (type) => {
    if (!rows.has(type)) rows.set(type, (masterResources || []).find((m) => m.type === type) || null);
    return rows.get(type);
  };
  return (npcs || []).map((n) => {
    const row = rowOf(n.type) || {};
    return { id: n.id, type: n.type, action: row.action, passable: row.passable, size: row.size, sizeX: row.sizeX, sizeY: row.sizeY, position: { x: n.x, y: n.y } };
  });
}

/**
 * One passability test over several grids. `grids`: [{ dc, dr, tiles, resources, npcs }], the live one
 * at (0, 0); a cell with no grid is closed. Each grid's own test (Pathfinding.buildPassability: ground,
 * impassable resources, doors by key, NPC bodies, a boat on water only) is built when first asked.
 */
export function buildWorldPassability(grids, { masterResources, currentPlayer }) {
  const cells = new Array(9).fill(null);
  for (const g of grids || []) {
    if (!g || Math.abs(g.dc) > 1 || Math.abs(g.dr) > 1 || !Array.isArray(g.tiles) || !g.tiles.length) continue;
    cells[(g.dr + 1) * 3 + (g.dc + 1)] = { g, test: null };
  }
  return (x, y) => {
    const dc = Math.floor(x / GRID), dr = Math.floor(y / GRID);
    if (dc < -1 || dc > 1 || dr < -1 || dr > 1) return false;
    const cell = cells[(dr + 1) * 3 + (dc + 1)];
    if (!cell) return false;
    if (!cell.test) cell.test = buildPassability({ tiles: cell.g.tiles, resources: cell.g.resources, npcs: cell.g.npcs, masterResources, currentPlayer });
    return cell.test(x - dc * GRID, y - dr * GRID);
  };
}
