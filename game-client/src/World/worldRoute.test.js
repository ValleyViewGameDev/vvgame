/**
 * A route across the grids drawn around the player's (worldRoute.js, with the real Pathfinding
 * search). Maps here are a few tiles of interest set into full 64 x 64 grids.
 * Run: CI=true npx react-scripts test --watchAll=false worldRoute
 */
import { findPath } from '../Utils/Pathfinding';
import { WORLD_AREA, buildWorldPassability, noCornerHop, crossingOf, rebase, ringNpcs, offGrid, gridOf } from './worldRoute';

jest.mock('../GameFeatures/Doors/Doors.js', () => ({ checkDoorAccess: () => ({ hasAccess: false }) }));

const master = [
  { type: 'g', category: 'tile', passable: true }, { type: 'w', category: 'tile', passable: false },
  { type: 'Cow', category: 'npc', action: 'graze', passable: false }, { type: 'Spawner', category: 'npc', action: 'spawn', passable: false },
  { type: 'Dragon', category: 'npc', action: 'attack', passable: false, sizeX: 2, sizeY: 2 },
];
/** A grid of grass at (dc, dr) with walls: `walls` is a list of [x, y] or { col: x, from, to } / { row: y, from, to } runs. */
function grid(dc, dr, walls = [], extra = {}) {
  const tiles = Array.from({ length: 64 }, () => Array(64).fill('g'));
  const resources = [];
  for (const w of walls) {
    if (Array.isArray(w)) resources.push({ type: 'Wall', x: w[0], y: w[1], passable: false });
    else if ('col' in w) for (let y = w.from; y <= w.to; y++) resources.push({ type: 'Wall', x: w.col, y, passable: false });
    else for (let x = w.from; x <= w.to; x++) resources.push({ type: 'Wall', x, y: w.row, passable: false });
  }
  return { dc, dr, tiles, resources, npcs: [], ...extra };
}
const route = (grids, from, to, player = {}) => findPath(from, to, buildWorldPassability(grids, { masterResources: master, currentPlayer: player }), { area: WORLD_AREA });
/** Every step is to a neighbouring tile and never over the corner where four grids meet. */
function expectWalkable(path, from) {
  let at = from;
  for (const step of path) {
    expect(Math.max(Math.abs(step.x - at.x), Math.abs(step.y - at.y))).toBe(1);
    expect(noCornerHop(at.x, at.y, step.x, step.y)).toBe(true);
    at = step;
  }
}

describe('the helpers', () => {
  test('which grid a tile is in, and which crossing a step makes', () => {
    expect([gridOf(-64), gridOf(-1), gridOf(0), gridOf(63), gridOf(64), gridOf(127)]).toEqual([-1, -1, 0, 0, 1, 1]);
    expect(offGrid({ x: 0, y: 63 })).toBe(false);
    expect(offGrid({ x: 64, y: 3 })).toBe(true);
    expect(crossingOf({ x: 10, y: 10 })).toBeNull();
    expect(crossingOf({ x: 64, y: 10 })).toEqual({ dc: 1, dr: 0 });
    expect(crossingOf({ x: -1, y: 10 })).toEqual({ dc: -1, dr: 0 });
    expect(crossingOf({ x: 10, y: -1 })).toEqual({ dc: 0, dr: -1 });
    expect(crossingOf({ x: 10, y: 64 })).toEqual({ dc: 0, dr: 1 });
  });
  test('after a crossing the rest of the route is the same tiles in the next grid\'s numbers', () => {
    expect(rebase([{ x: 65, y: 10 }, { x: 66, y: 11 }], 1, 0)).toEqual([{ x: 1, y: 10 }, { x: 2, y: 11 }]);
    expect(rebase([{ x: 5, y: -2 }], 0, -1)).toEqual([{ x: 5, y: 62 }]);
    expect(rebase(null, 1, 0)).toEqual([]);
  });
  test('a diagonal step may cross one border, never two', () => {
    expect(noCornerHop(63, 10, 64, 11)).toBe(true);
    expect(noCornerHop(63, 63, 64, 64)).toBe(false);
    expect(noCornerHop(0, 0, -1, -1)).toBe(false);
    expect(noCornerHop(10, 10, 11, 11)).toBe(true);
  });
  test('a ring grid\'s NPCs block as bodies do; a Spawner does not', () => {
    const npcs = ringNpcs([{ id: 'a', type: 'Cow', x: 3, y: 3 }, { id: 's', type: 'Spawner', x: 5, y: 3 }, { id: 'd', type: 'Dragon', x: 8, y: 8 }, { id: 'u', type: 'Unknown', x: 9, y: 3 }], master);
    const open = buildWorldPassability([grid(0, 0), grid(1, 0, [], { npcs })], { masterResources: master, currentPlayer: {} });
    expect(open(64 + 3, 3)).toBe(false);
    expect(open(64 + 5, 3)).toBe(true);
    expect(open(64 + 9, 8)).toBe(false);  // the Dragon's body is 2 x 2 from (8, 8): (9, 7) and (9, 8) too
    expect(open(64 + 9, 7)).toBe(false);
    expect(open(64 + 9, 3)).toBe(true);   // a type the master table does not know blocks nothing
  });
});

describe('a route across grids', () => {
  test('straight over an open border', () => {
    const path = route([grid(0, 0), grid(1, 0)], { x: 60, y: 10 }, { x: 70, y: 10 });
    expect(path).toHaveLength(10);
    expect(path[path.length - 1]).toEqual({ x: 70, y: 10 });
    expectWalkable(path, { x: 60, y: 10 });
  });

  test('crosses where the way is, not at the nearest edge tile', () => {
    // the live grid's east side is walled but for a gap at row 30; the tap is straight across, at row 10
    const live = grid(0, 0, [{ col: 63, from: 0, to: 29 }, { col: 63, from: 31, to: 63 }]);
    const path = route([live, grid(1, 0)], { x: 60, y: 10 }, { x: 70, y: 10 });
    expect(path.length).toBeGreaterThan(0);
    expect(path[path.length - 1]).toEqual({ x: 70, y: 10 });
    expect(path.some((s) => s.x === 63 && s.y === 30)).toBe(true);  // through the gap
    expect(path.filter((s) => s.x === 63)).toEqual([{ x: 63, y: 30 }]);
    expectWalkable(path, { x: 60, y: 10 });
  });

  test('into the grid on the diagonal: two borders, one at a time', () => {
    const grids = [grid(0, 0), grid(1, 0), grid(0, -1), grid(1, -1)];
    const from = { x: 61, y: 2 }, to = { x: 66, y: -3 };
    const path = route(grids, from, to);
    expect(path[path.length - 1]).toEqual(to);
    expectWalkable(path, from);
    expect(path.length).toBe(6); // five diagonals would hop the corner: one more step goes round it
  });

  test('round by the next grid, to a tile of THIS grid a wall cuts off', () => {
    // a wall right down the live grid at column 30; the way round is through the grid to the north
    const live = grid(0, 0, [{ col: 30, from: 0, to: 63 }]);
    const from = { x: 20, y: 5 }, to = { x: 40, y: 5 };
    expect(route([live], from, to)).toEqual([]);              // no way inside the grid
    const path = route([live, grid(0, -1)], from, to);
    expect(path[path.length - 1]).toEqual(to);
    expect(path.some((s) => s.y < 0)).toBe(true);
    expectWalkable(path, from);
  });

  test('a grid that is not there is closed, and so is everything beyond the nine', () => {
    expect(route([grid(0, 0)], { x: 60, y: 10 }, { x: 70, y: 10 })).toEqual([]);
    expect(route([grid(0, 0), grid(1, 0)], { x: 60, y: 10 }, { x: 130, y: 10 })).toEqual([]);
    const open = buildWorldPassability([grid(0, 0), grid(1, 0), grid(2, 0)], { masterResources: master, currentPlayer: {} });
    expect(open(128, 10)).toBe(false); // two grids away is not part of the board, even if handed in
    expect(open(127, 10)).toBe(true);
  });

  test('a tap on something blocked ends beside it; a boat keeps to water across the border', () => {
    const east = grid(1, 0, [[6, 10]]);
    const path = route([grid(0, 0), east], { x: 60, y: 10 }, { x: 70, y: 10 });
    expect(path[path.length - 1]).toEqual({ x: 69, y: 10 });
    const river = (dc) => { const g = grid(dc, 0); for (let x = 0; x < 64; x++) g.tiles[10][x] = 'w'; return g; };
    const boat = route([river(0), river(1)], { x: 60, y: 10 }, { x: 70, y: 10 }, { isinboat: true });
    expect(boat).toHaveLength(10);
    expect(boat.every((s) => s.y === 10)).toBe(true);
    expect(route([river(0), river(1)], { x: 60, y: 10 }, { x: 70, y: 12 }, { isinboat: true })).toEqual([]); // the bank
  });

  test('how long the worst case takes: no way at all, all nine grids searched', () => {
    const grids = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const g = grid(dc, dr);
      for (let i = 0; i < 2500; i++) g.resources.push({ type: 'Tuft', x: (i * 37) % 64, y: (i * 11 + Math.floor(i / 64)) % 64, passable: true });
      grids.push(g);
    }
    // the goal is an island: a ring of wall round (100, 100)
    const se = grids.find((g) => g.dc === 1 && g.dr === 1);
    for (let d = -2; d <= 2; d++) for (const [x, y] of [[36 + d, 34], [36 + d, 38], [34, 36 + d], [38, 36 + d]]) se.resources.unshift({ type: 'Wall', x, y, passable: false });
    route(grids, { x: 10, y: 10 }, { x: 100, y: 100 }); // warm
    const t0 = performance.now();
    const path = route(grids, { x: 10, y: 10 }, { x: 100, y: 100 });
    const ms = performance.now() - t0;
    expect(path).toEqual([]);
    process.stdout.write(`a route search over nine grids that finds no way: ${ms.toFixed(1)} ms\n`);
    expect(ms).toBeLessThan(400);
  });
});

// Owner 2026-12-07, Oberon in 1011153 tapping the pavement just inside 1011154: "it says I can't go that
// way", and a tap further in went round by another grid. 1011154 has a 4 x 4 Mountain Large anchored on
// its EAST edge (63, 5), so its footprint runs on to x = 64..66, off the grid. Those tiles were counted
// as (0..2, 3..6): the pavement at the grid's WEST edge, where the route comes in.
describe('a thing whose footprint hangs over its grid\'s edge', () => {
  const overhang = () => {
    const shadows = [];
    for (let dx = 0; dx < 4; dx++) for (let dy = 0; dy < 4; dy++) if (dx || dy) shadows.push({ type: 'shadow', x: 63 + dx, y: 5 - dy, passable: false });
    return { resources: [{ type: 'Mountain Large', x: 63, y: 5, passable: false }, ...shadows] };
  };
  test('closes only the tiles it stands on, in a search of one grid', () => {
    const g = grid(0, 0, [], overhang());
    const open = buildWorldPassability([g], { masterResources: master, currentPlayer: {} });
    for (let y = 2; y <= 6; y++) for (let x = 0; x <= 2; x++) expect(open(x, y)).toBe(true);
    expect(open(63, 5)).toBe(false);
    expect(open(63, 2)).toBe(false);
    expect(findPath({ x: 5, y: 4 }, { x: 0, y: 4 }, open)).toHaveLength(5);
  });
  test('and the route across the border into that grid is the short one', () => {
    const east = grid(1, 0, [], overhang());
    const path = route([grid(0, 0), east, grid(0, -1), grid(1, -1)], { x: 60, y: 3 }, { x: 64, y: 3 });
    expect(path).toEqual([{ x: 61, y: 3 }, { x: 62, y: 3 }, { x: 63, y: 3 }, { x: 64, y: 3 }]);
    expect(route([grid(0, 0), east], { x: 60, y: 4 }, { x: 66, y: 4 })).toHaveLength(6);
  });
  test('an NPC body reaching past the edge does the same', () => {
    const npcs = ringNpcs([{ id: 'd', type: 'Dragon', x: 63, y: 5 }], master); // 2 x 2: (63..64, 4..5)
    const open = buildWorldPassability([grid(0, 0, [], { npcs })], { masterResources: master, currentPlayer: {} });
    expect(open(0, 5)).toBe(true);
    expect(open(0, 6)).toBe(true);
    expect(open(63, 4)).toBe(false);
  });
});
