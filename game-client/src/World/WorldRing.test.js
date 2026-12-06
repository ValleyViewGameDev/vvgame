import axios from 'axios';
import WorldRing, { shiftGridCoord } from './WorldRing';
import { setSeamlessWorldOn } from './seamlessWorld';
import GlobalGridStateTilesAndResources from '../GridState/GlobalGridStateTilesAndResources';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } })); // axios ships as ESM, which jest does not transform
jest.mock('../AppInit', () => ({ enrichGridResources: (raw) => raw }));

// settlement (1,1): a town at cell (3,3), valleys round it, except someone's homestead to the north-west
// and the player's own to the west
const cells = () => {
  const c = Array(64).fill('V');
  c[3 * 8 + 3] = 'T'; c[2 * 8 + 2] = 'H'; c[3 * 8 + 2] = 'M';
  return c.join('');
};
const worldMap = () => ({
  settlements: Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, col) => ({ settlementId: `${r}${col}`, type: 'valley', open: true, cells: cells() }))),
});
const TOWN = 1133; // settlement (1,1), grid (3,3)
const grid = (gridCoord) => ({ _id: `g${gridCoord}`, gridCoord, gridType: 'valley1', tiles: [['g']], resources: [], NPCsInGrid: { a: { id: 'a', type: 'Cow', position: { x: 2, y: 3 } } } });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  GlobalGridStateTilesAndResources.setWorldMap(worldMap());
  axios.post.mockReset();
  axios.post.mockImplementation((url, body) => Promise.resolve({ data: { grid: grid(body.gridCoord), ownerUsername: null } }));
  setSeamlessWorldOn(true);
  WorldRing.setCentre(null, null);
});

test('shiftGridCoord steps across a settlement border and stops at the frontier edge', () => {
  expect(shiftGridCoord(1133, 0, 1)).toBe(1134);
  expect(shiftGridCoord(1137, 0, 1)).toBe(1230);  // east out of settlement (1,1) into (1,2)
  expect(shiftGridCoord(1103, -1, 0)).toBe(173);  // north into settlement (0,1), its bottom row
  expect(shiftGridCoord(0, -1, 0)).toBeNull();
  expect(shiftGridCoord(7777, 0, 1)).toBeNull();
});

test('in a town: the valleys round it are loaded, homesteads are left as the green field', async () => {
  WorldRing.setCentre(TOWN, 'town', { playerId: 'p1', masterResources: [{ type: 'x' }] });
  await settle(); await settle(); await settle(); await settle();
  const ring = WorldRing.getEntries();
  expect(ring.map((e) => e.gridCoord).sort()).toEqual([1123, 1124, 1134, 1142, 1143, 1144]); // not 1122 (H), not 1132 (M)
  expect(ring.every((e) => e.ready && e.bundle)).toBe(true);
  expect(WorldRing.entryFor(1134)).toMatchObject({ dr: 0, dc: 1, npcs: [{ type: 'Cow', x: 2, y: 3 }] });
  expect(WorldRing.entryFor(1143)).toMatchObject({ dr: 1, dc: 0 });
  expect(WorldRing.bundleFor(1134).grid._id).toBe('g1134');
});

test('no ring on a homestead, in a dungeon, or with the switch off', () => {
  WorldRing.setCentre(1132, 'homestead', { playerId: 'p1', masterResources: [{ type: 'x' }] });
  expect(WorldRing.hasRing()).toBe(false);
  WorldRing.setCentre(null, 'dungeon');
  expect(WorldRing.hasRing()).toBe(false);
  setSeamlessWorldOn(false);
  WorldRing.setCentre(TOWN, 'town');
  expect(WorldRing.hasRing()).toBe(false);
  expect(axios.post).not.toHaveBeenCalled();
});

test('walking east: the grid left is adopted from the live stores, shared grids are kept, the far column is dropped', async () => {
  WorldRing.setCentre(TOWN, 'town', { playerId: 'p1', masterResources: [{ type: 'x' }] });
  await settle(); await settle(); await settle(); await settle();
  const kept = WorldRing.entryFor(1124);
  axios.post.mockClear();
  WorldRing.adoptLive(TOWN, { tiles: [['d']], resources: [{ type: 'Oak Tree', x: 1, y: 1 }], npcs: { b: { id: 'b', type: 'Sheep', position: { x: 5, y: 6 } } } });
  WorldRing.setCentre(1134, 'valley1');
  expect(WorldRing.entryFor(1134)).toBeNull();                       // the grid entered is live now, not ring
  expect(WorldRing.entryFor(TOWN)).toMatchObject({ ready: true, dc: -1, dr: 0, bundle: null, npcs: [{ type: 'Sheep', x: 5, y: 6 }] });
  expect(WorldRing.entryFor(1124)).toBe(kept);                       // still in the ring: kept, re-placed
  expect(kept).toMatchObject({ dr: -1, dc: 0 });
  expect(WorldRing.entryFor(1142)).toBeNull();                       // two columns away now
  expect(WorldRing.bundleFor(TOWN)).toBeNull();                      // no walking back without a fade until its bundle is fetched again
  await settle(); await settle(); await settle(); await settle();
  expect(WorldRing.bundleFor(TOWN).grid._id).toBe(`g${TOWN}`);       // fetched by itself (and `refresh` asks again after the commit)
  expect(WorldRing.entryFor(TOWN).tiles).toEqual([['d']]);           // the live picture is kept
});

describe('where the drawn world fades out (fadeSides)', () => {
  const sidesOf = () => Object.fromEntries(WorldRing.fadeSides().map((f) => [f.gridCoord, f.sides.join('')]));

  test('a valley fades on every side that faces nothing drawn: out of the nine, or a cell the ring does not hold', async () => {
    WorldRing.setCentre(TOWN, 'town', { playerId: 'p1', masterResources: [{ type: 'x' }] });
    await settle(); await settle(); await settle(); await settle();
    expect(sidesOf()).toEqual({
      1123: 'NW',   // north of the town: out to the north, and the homestead (1122) to its west
      1124: 'NE',   // the north-east corner: out both ways
      1134: 'E',
      1142: 'NSW',  // south-west: out south and west, and the player's own homestead (1132) to its north
      1143: 'S',
      1144: 'ES',
    });
  });

  test('a town in the ring keeps its hard edge, and the grid the player is in is never in the list', async () => {
    WorldRing.setCentre(1134, 'valley1', { playerId: 'p1', masterResources: [{ type: 'x' }] }); // the valley east of the town
    await settle(); await settle(); await settle(); await settle();
    const sides = sidesOf();
    expect(WorldRing.entryFor(TOWN)).toMatchObject({ dr: 0, dc: -1 }); // the town is drawn, to the west
    expect(sides[TOWN]).toBeUndefined();
    expect(sides[1134]).toBeUndefined();
    expect(sides[1123]).toBe('NW');   // north-west of the player: the town is south of it, drawn, so not S
    expect(sides[1135]).toBe('E');
  });

  test('a cell the server refused is not drawn: its neighbours fade toward it', async () => {
    axios.post.mockImplementation((url, body) => (body.gridCoord === 1124
      ? Promise.reject({ response: { status: 403 } })
      : Promise.resolve({ data: { grid: grid(body.gridCoord), ownerUsername: null } })));
    WorldRing.setCentre(TOWN, 'town', { playerId: 'p1', masterResources: [{ type: 'x' }] });
    await settle(); await settle(); await settle(); await settle(); await settle();
    const sides = sidesOf();
    expect(sides[1124]).toBeUndefined();
    expect(sides[1123]).toBe('NEW');  // now also east, toward the refused cell
    expect(sides[1134]).toBe('NE');
  });

  test('no ring, nothing fades', () => {
    WorldRing.setCentre(1132, 'homestead', { playerId: 'p1', masterResources: [{ type: 'x' }] });
    expect(WorldRing.fadeSides()).toEqual([]);
  });
});

test('a neighbour held for over an hour is loaded again before it is used; a copy the server made again is redrawn', async () => {
  WorldRing.setCentre(TOWN, 'town', { playerId: 'p1', masterResources: [{ type: 'x' }] });
  await settle(); await settle(); await settle(); await settle();
  const before = WorldRing.entryFor(1134);
  expect(before.bundle.grid._id).toBe('g1134');
  const version = before.version;

  // an hour and a bit later (the tab was left open); meanwhile the server deleted the never-entered
  // copy of 1134 and makes a new one when asked (game-server/utils/unenteredCopies.js)
  const realNow = Date.now;
  const later = realNow() + 61 * 60 * 1000;
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => later);
  axios.post.mockClear();
  axios.post.mockImplementation((url, body) => Promise.resolve({
    data: { grid: body.gridCoord === 1134 ? { ...grid(1134), _id: 'g1134-again', tiles: [['w']] } : grid(body.gridCoord), ownerUsername: null },
  }));
  try {
    expect(WorldRing.bundleFor(1134)).toBeNull();                    // not crossed into on an old bundle
    expect(WorldRing.entryFor(1134)).toMatchObject({ ready: true }); // still drawn meanwhile
    expect(WorldRing.getEntries().every((e) => !e.bundle && e.ready)).toBe(true); // every one of them is as old
    for (let i = 0; i < 12; i++) await settle();                     // two at a time
    expect(axios.post.mock.calls.map((c) => c[1].gridCoord)).toContain(1134);
    expect(WorldRing.bundleFor(1134).grid._id).toBe('g1134-again');
    expect(WorldRing.entryFor(1134).tiles).toEqual([['w']]);         // the new copy's ground, not the deleted one's
    expect(WorldRing.entryFor(1134).version).toBeGreaterThan(version); // so its picture is built again
    // a copy that is the same one keeps its picture
    const same = WorldRing.entryFor(1124);
    expect(same.bundle.grid._id).toBe('g1124');
    expect(same.version).toBe(1);
  } finally {
    clock.mockRestore();
  }
});
