/**
 * A tap-to-walk across grid borders (PlayerMovement.walkTo with World/worldRoute.js, owner 2026-12-05):
 * the real walk loop and the real route search, in a small pretend world. The crossing itself
 * (GridManagement.changePlayerLocation) is stood in for: it moves the pretend world's centre, puts the
 * player on the arrival tile, calls continueAfterCrossing and holds the grid-change lock for a while,
 * as the real one does until the server confirms.
 * Steps take 90 ms each, on real timers, so the walks here are short.
 * Run: CI=true npx react-scripts test --watchAll=false playerWalk
 */
import { walkTo, setMovementContext, continueAfterCrossing, stopMovement } from './PlayerMovement';
import GlobalGridStateTilesAndResources from './GridState/GlobalGridStateTilesAndResources';
import locationChangeManager from './Utils/LocationChangeManager';

const mockW = {
  cells: {},                 // 'row,col' -> { tiles, resources, npcs }
  centre: { r: 1, c: 1 },    // the cell the player is in
  pos: { x: 0, y: 0 },       // the player's tile in it
  ring: true,                // is there a ring to plan over
  left: null,                // { coord, until }: the grid just walked out of has no bundle until then
  trail: [],                 // every tile stood on, as absolute tiles of the pretend world
  crossings: [],
  confirmMs: 0,              // how long a crossing keeps the grid-change lock after the player has landed
  bundleMs: 0,               // how long the grid just left is without its bundle
  cross: () => {},
};
const mockCoord = (r, c) => r * 10 + c;
const mockEntries = () => {
  if (!mockW.ring) return [];
  const out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const cell = mockW.cells[`${mockW.centre.r + dr},${mockW.centre.c + dc}`];
    if (!cell || (!dr && !dc)) continue;
    const gridCoord = mockCoord(mockW.centre.r + dr, mockW.centre.c + dc);
    const waiting = mockW.left && mockW.left.coord === gridCoord && Date.now() < mockW.left.until;
    out.push({ gridCoord, dr, dc, ready: true, bundle: waiting ? null : {}, tiles: cell.tiles, resources: cell.resources, npcs: cell.npcs, failedAt: 0, refused: false });
  }
  return out;
};

jest.mock('./GridState/PlayersInGrid', () => ({ __esModule: true, default: {
  getPlayersInGrid: () => ({ p1: { position: mockW.pos } }),
  getPlayerPosition: () => mockW.pos,
  updatePC: (gridId, id, props) => { if (props.position) { mockW.pos = props.position; mockW.trail.push({ x: mockW.centre.c * 64 + props.position.x, y: mockW.centre.r * 64 + props.position.y }); } },
  flushReactSync: () => {},
} }));
jest.mock('./GridState/GridStateNPCs', () => ({ __esModule: true, default: { getNPCsInGrid: () => ({}) } }));
jest.mock('./GameFeatures/Combat/tileHazards', () => ({ burnTick: () => {} }));
jest.mock('./UI/FloatingText', () => ({ __esModule: true, default: { addFloatingText: () => {} } }));
jest.mock('./Utils/GridPrefetch', () => ({ prefetchNeighbour: () => {} }));
jest.mock('./Render/PixiRenderer/PixiCamera', () => ({ __esModule: true, default: {} }));
jest.mock('./GameFeatures/Doors/Doors.js', () => ({ checkDoorAccess: () => ({ hasAccess: false }), canPassThroughDoor: () => false }));
jest.mock('./World/seamlessWorld', () => ({ isSeamlessWorldOn: () => true }));
jest.mock('./World/WorldRing', () => ({ __esModule: true, default: {
  hasRing: () => mockW.ring,
  getEntries: () => mockEntries(),
  entryFor: (coord) => mockEntries().find((e) => e.gridCoord === Number(coord)) || null,
} }));
jest.mock('./GameFeatures/Transit/Transit', () => ({
  canTravel: (coord, dir) => {
    const [dr, dc] = { N: [-1, 0], S: [1, 0], E: [0, 1], W: [0, -1] }[dir];
    const r = Math.floor(coord / 10) + dr, c = (coord % 10) + dc;
    return mockW.cells[`${r},${c}`] ? { ok: true, gridCoord: mockCoord(r, c) } : { ok: false, reason: 10021 };
  },
  handleTransitSignpost: (...args) => mockW.cross(args), // (a plain function: CRA's jest resets jest.fn() implementations before every test)
}));

const master = [{ type: 'g', category: 'tile', passable: true }, { type: 'w', category: 'tile', passable: false }];
/** A grid of grass; `walls`: [x, y] tiles or { col, from, to } runs. */
function cell(walls = []) {
  const tiles = Array.from({ length: 64 }, () => Array(64).fill('g'));
  const resources = [];
  for (const w of walls) {
    if (Array.isArray(w)) resources.push({ type: 'Wall', x: w[0], y: w[1], passable: false });
    else for (let y = w.from; y <= w.to; y++) resources.push({ type: 'Wall', x: w.col, y, passable: false });
  }
  return { tiles, resources, npcs: [] };
}
/** Make the centre cell the live grid, as an arrival does. */
function install() {
  const live = mockW.cells[`${mockW.centre.r},${mockW.centre.c}`];
  const coord = mockCoord(mockW.centre.r, mockW.centre.c);
  GlobalGridStateTilesAndResources.setTiles(live.tiles);
  GlobalGridStateTilesAndResources.setResources(live.resources);
  setMovementContext({
    currentPlayer: { _id: 'p1', skills: [{ type: 'Horse', quantity: 1 }], location: { g: `g${coord}`, gridCoord: coord } },
    TILE_SIZE: 45, masterResources: master, updateStatus: () => {},
  });
}
function start(cells, at) {
  mockW.cells = cells; mockW.centre = { r: 1, c: 1 }; mockW.pos = { ...at };
  mockW.ring = true; mockW.left = null; mockW.trail = []; mockW.crossings = []; mockW.confirmMs = 0; mockW.bundleMs = 0;
  install();
}
// the stand-in for the crossing (see the header)
mockW.cross = (args) => {
  const direction = String(args[1]).replace('Signpost ', '');
  const arrival = args[16]?.seamlessArrival || null;
  mockW.crossings.push({ direction, arrival });
  if (!arrival) return;
  const lock = locationChangeManager.tryAcquire('a pretend crossing');
  if (!lock) { mockW.crossings.push({ refused: true }); return; }
  const [dr, dc] = { N: [-1, 0], S: [1, 0], E: [0, 1], W: [0, -1] }[direction];
  setTimeout(() => {
    mockW.left = { coord: mockCoord(mockW.centre.r, mockW.centre.c), until: Date.now() + mockW.bundleMs };
    mockW.centre = { r: mockW.centre.r + dr, c: mockW.centre.c + dc };
    mockW.pos = { ...arrival };
    mockW.trail.push({ x: mockW.centre.c * 64 + arrival.x, y: mockW.centre.r * 64 + arrival.y });
    install();
    setTimeout(() => continueAfterCrossing(dc, dr), 0);
    setTimeout(() => locationChangeManager.release(lock), mockW.confirmMs);
  }, 20);
};

const here = () => ({ r: mockW.centre.r, c: mockW.centre.c, x: mockW.pos.x, y: mockW.pos.y });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, ms = 8000) {
  const t0 = Date.now();
  while (!test()) { if (Date.now() - t0 > ms) return false; await sleep(20); }
  return true;
}
/** The player never jumped: each tile stood on is beside the last (absolute tiles, so across borders too). */
function expectUnbroken(from) {
  let at = from;
  for (const t of mockW.trail) { expect(Math.max(Math.abs(t.x - at.x), Math.abs(t.y - at.y))).toBeLessThanOrEqual(1); at = t; }
}

beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { stopMovement(); locationChangeManager.release(); jest.restoreAllMocks(); });
jest.setTimeout(20000);

test('a tap into the next grid crosses where the way is, and walks on to the tile tapped', async () => {
  // the live grid's east side is walled but for a gap at row 14; the tap is straight across at row 10
  start({ '1,1': cell([{ col: 63, from: 0, to: 13 }, { col: 63, from: 15, to: 63 }]), '1,2': cell() }, { x: 60, y: 10 });
  const steps = walkTo(70, 10);
  expect(steps).toBeGreaterThan(10);                       // not the straight ten: round by the gap
  expect(await until(() => here().c === 2 && here().x === 6 && here().y === 10)).toBe(true);
  expect(mockW.crossings).toHaveLength(1);
  expect(mockW.crossings[0].direction).toBe('E');
  expect(mockW.crossings[0].arrival.x).toBe(0);
  expect(mockW.trail.some((t) => t.x === 64 + 63 && t.y === 64 + 14)).toBe(true); // through the gap
  expectUnbroken({ x: 64 + 60, y: 64 + 10 });
});

test('into the grid on the diagonal: two crossings, the second waiting for the first to be confirmed', async () => {
  start({ '1,1': cell(), '1,2': cell(), '0,1': cell(), '0,2': cell() }, { x: 61, y: 2 });
  mockW.confirmMs = 400;                                    // several steps' worth
  expect(walkTo(66, -3)).toBe(6);
  expect(await until(() => here().r === 0 && here().c === 2 && here().x === 2 && here().y === 61)).toBe(true);
  expect(mockW.crossings.filter((c) => c.arrival)).toHaveLength(2);
  expect(mockW.crossings.some((c) => c.refused)).toBe(false); // it waited; it did not walk into the lock
  expectUnbroken({ x: 64 + 61, y: 64 + 2 });
});

test('to a tile of this grid that a wall cuts off: out by the next grid and back in, waiting for its bundle', async () => {
  start({ '1,1': cell([{ col: 30, from: 0, to: 63 }]), '0,1': cell() }, { x: 28, y: 1 });
  mockW.bundleMs = 300;                                     // the grid just left is fetched again
  expect(walkTo(32, 1)).toBeGreaterThan(0);
  expect(await until(() => here().r === 1 && here().x === 32 && here().y === 1)).toBe(true);
  expect(mockW.crossings.map((c) => c.direction)).toEqual(['N', 'S']);
  expect(mockW.crossings.every((c) => c.arrival)).toBe(true); // both seamless: it never fell back to a fade
  expectUnbroken({ x: 64 + 28, y: 64 + 1 });
});

test('no way into the grid tapped: nothing moves', async () => {
  start({ '1,1': cell(), '1,2': cell([{ col: 0, from: 0, to: 63 }]) }, { x: 60, y: 10 });
  expect(walkTo(70, 10)).toBe(0);
  await sleep(200);
  expect(here()).toEqual({ r: 1, c: 1, x: 60, y: 10 });
  expect(mockW.crossings).toHaveLength(0);
});

test('a walk stopped while its route waits to carry on (a modal, a zoom out) does not start again', async () => {
  start({ '1,1': cell(), '1,2': cell() }, { x: 62, y: 10 });
  walkTo(70, 10);
  expect(await until(() => mockW.crossings.length === 1)).toBe(true);
  stopMovement();                                           // what a modal, a zoom out or a blur does
  await sleep(400);
  expect(here().c).toBe(2);
  expect(here().x).toBe(0);                                 // it landed and stayed
});

test('with no ring to plan over, a tap beyond the edge is the older walk: to the edge tile, then across', async () => {
  start({ '1,1': cell(), '1,2': cell() }, { x: 60, y: 10 });
  mockW.ring = false;
  expect(walkTo(70, 10)).toBe(4);                           // three steps to the edge and the crossing
  expect(await until(() => mockW.crossings.length === 1)).toBe(true);
  expect(here()).toEqual({ r: 1, c: 1, x: 63, y: 10 });
  expect(mockW.crossings[0]).toEqual({ direction: 'E', arrival: null }); // not seamless: the signpost-style crossing
});
