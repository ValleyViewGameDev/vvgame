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
