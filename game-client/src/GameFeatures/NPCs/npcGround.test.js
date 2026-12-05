/**
 * npcFitter (npcGround.js) is npcFitsAt asked many times about one moment: one table of the grid
 * instead of a look through every resource and every NPC for each tile. The two must never
 * disagree, so every anchor on and around several maps is asked of both. And the reason it exists:
 * a route search that finds no way, on a grid of real size, must be quick.
 * Run: CI=true npx react-scripts test --watchAll=false npcGround
 */
import NPC from './AllNPCsShared';
import GlobalGridStateTilesAndResources from '../../GridState/GlobalGridStateTilesAndResources';
import { npcFitsAt, npcFitter } from './npcGround';

const mockWorld = { npcs: {}, player: { playerId: 'p1', hp: 1, position: { x: 0, y: 0 } } };

jest.mock('../../GridState/GridStateNPCs', () => ({ __esModule: true, default: {
  updateNPCPosition: jest.fn(), updateNPC: jest.fn(async () => {}), getNPCsInGrid: () => mockWorld.npcs, syncReact: jest.fn(),
} }));
jest.mock('../../GridState/PlayersInGrid', () => ({ __esModule: true, default: {
  getLocalRecord: () => mockWorld.player, getPlayersInGrid: () => ({ p1: mockWorld.player }), updatePC: jest.fn(), flushAfterTransaction: jest.fn(),
} }));
jest.mock('../../Utils/TuningManager', () => ({
  getMasterResources: () => [
    { type: 'g', category: 'tile', passable: true }, { type: 'd', category: 'tile', passable: true },
    { type: 'w', category: 'tile', passable: false }, { type: 'l', category: 'tile', passable: true },
  ],
  getGlobalTuning: () => ({ tileHazards: { l: true } }),
}));
jest.mock('../Doors/Doors.js', () => ({ checkDoorAccess: () => ({ hasAccess: false }) }));
jest.mock('../../Utils/worldHelpers', () => ({ calculateDistance: (a, b) => Math.hypot(a.x - b.x, a.y - b.y) }));
jest.mock('../../Utils/GridManagement', () => ({ isWallBlocking: () => false }));
jest.mock('../../Sound/SoundManager', () => ({ __esModule: true, default: { playSFX: jest.fn() } }));
jest.mock('../../VFX/VFX', () => ({ createImpactEffect: jest.fn() }));
jest.mock('../../Render/PixiRenderer/CombatFX', () => ({ __esModule: true, default: new Proxy({ FX: { WINDUP_MS: 0 } }, { get: (t, k) => (k in t ? t[k] : () => {}) }) }));
jest.mock('./NPCGrazeBehavior', () => ({ attachGrazingBehavior: () => {} }));
jest.mock('./NPCQuestBehavior', () => ({ attachQuestBehavior: () => {} }));
jest.mock('./NPCHealBehavior', () => ({ attachHealBehavior: () => {} }));
jest.mock('./NPCSpawnerBehavior', () => ({ attachSpawnBehavior: () => {} }));
jest.mock('./NPCWorkerBehavior', () => ({ attachFarmerBehavior: () => {} }));
jest.mock('./NPCCitizenBehavior', () => ({ attachCitizenBehavior: () => {} }));
jest.mock('./NPCTraderBehavior', () => ({ attachTraderBehavior: () => {} }));

/** '.' grass, ':' dirt, '~' water, '^' lava, '#' a wall, 'D' a door, 'T' a passable thing (a path stone). */
function world(rows) {
  const tiles = rows.map((r) => [...r].map((c) => (c === ':' ? 'd' : c === '~' ? 'w' : c === '^' ? 'l' : 'g')));
  const resources = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c === '#') resources.push({ type: 'Stone Wall', x, y, passable: false });
    if (c === 'D') resources.push({ type: 'Door', action: 'door', x, y, passable: false });
    if (c === 'T') resources.push({ type: 'Stone', x, y, passable: true });
  }));
  return { tiles, resources };
}

/** Ask both about every anchor on the map and two tiles beyond every edge; the number asked. */
function expectSame(npc, { tiles, resources }, npcs, playerTile) {
  const fits = npcFitter(npc, tiles, resources, npcs, playerTile);
  let asked = 0; const yes = [];
  for (let y = -2; y < tiles.length + 2; y++) for (let x = -2; x < tiles[0].length + 2; x++) {
    const want = npcFitsAt(npc, x, y, tiles, resources, npcs, playerTile);
    if (fits(x, y) !== want) throw new Error(`(${x}, ${y}): npcFitsAt says ${want}, npcFitter says ${!want}`);
    asked++; if (want) yes.push(`${x},${y}`);
  }
  return { asked, yes };
}

const MAP = [
  '..........',
  '..#..~~...',
  '..#..~~.T.',
  '..D....^^.',
  '..#.::....',
  '..#.::..#.',
  '..........',
];
const coyote = { id: 'c', type: 'Coyote', action: 'attack', validong: true, position: { x: 0, y: 0 } };
const demon = { id: 'd', type: 'Demon', action: 'attack', validong: true, validonl: true, sizeX: 2, sizeY: 2, position: { x: 0, y: 6 } };
const dragon = { id: 'g', type: 'Dragon', action: 'attack', validong: true, sizeX: 2, sizeY: 4, position: { x: 0, y: 6 } };
const cow = { id: 'k', type: 'Cow', action: 'graze', validong: true, position: { x: 0, y: 0 } };
const feste = { id: 'f', type: 'Feste', action: 'quest', validong: true, validond: true, passDoors: true, position: { x: 0, y: 0 } };
const row = { type: 'Imp', action: 'attack', validong: true, sizeX: 1, sizeY: 2 }; // a resources.json row: no id, no position (the Spawner asks)
const BODIES = [coyote, demon, dragon, cow, feste, row];

describe('npcFitter gives npcFitsAt\'s answer', () => {
  test('on bare ground, walls, water, lava and a door, for bodies of every shape', () => {
    const map = world(MAP);
    for (const npc of BODIES) {
      const { asked, yes } = expectSame(npc, map, null, null);
      expect(asked).toBe((MAP.length + 4) * (MAP[0].length + 4));
      expect(yes.length).toBeGreaterThan(0);   // the comparison is not of "no" with "no"
    }
    // the rules themselves, so both being wrong together would show
    const at = (npc, x, y) => npcFitter(npc, map.tiles, map.resources, null, null)(x, y);
    expect(at(coyote, 2, 3)).toBe(false);  // the door stops an enemy
    expect(at(feste, 2, 3)).toBe(true);    // and not someone on a story errand
    expect(at(coyote, 4, 4)).toBe(true);   // an enemy walks the road
    expect(at(cow, 4, 4)).toBe(false);     // a cow keeps to its grass
    expect(at(coyote, 7, 3)).toBe(false);  // lava
    expect(at(demon, 7, 4)).toBe(true);    // unless it is flagged for it (its body covers the lava at (7, 3) and (8, 3))
    expect(at(coyote, 8, 2)).toBe(true);   // a passable thing is no obstacle
    expect(at(demon, 1, 6)).toBe(false);   // its upper right tile would be the wall at (2, 5)
  });

  test('with other NPCs about (their whole bodies, spawners excepted, itself excepted) and the player', () => {
    const map = world(MAP);
    const others = [
      coyote, demon,
      { id: 'big', type: 'Phoenix', sizeX: 2, sizeY: 2, position: { x: 6, y: 6 } },
      { id: 'sp', type: 'Spawner', action: 'spawn', position: { x: 9, y: 0 } },
      { id: 'edge', type: 'Ogre', sizeX: 1, sizeY: 2, position: { x: 9, y: 0 } },       // half its body is off the grid
      { id: 'lost', type: 'Ghost' },                                                     // no position
      { id: 'mid', type: 'Wolf', position: { x: 3.6, y: 0.2 } },                         // mid-step
      null,
    ];
    const byId = Object.fromEntries(others.filter(Boolean).map((n) => [n.id, n]));
    for (const npc of BODIES) for (const npcs of [others, byId, []]) for (const player of [null, { x: 4, y: 6 }, { x: 0.4, y: 2.6 }, { x: -1, y: 3 }]) {
      expectSame(npc, map, npcs, player);
    }
    const at = (npc, x, y, player = null) => npcFitter(npc, map.tiles, map.resources, others, player)(x, y);
    expect(at(coyote, 0, 0)).toBe(true);                  // its own tile
    expect(at(cow, 0, 0)).toBe(false);                    // the coyote's
    expect(at(coyote, 7, 5)).toBe(false);                 // the upper right tile of the 2 x 2 at (6, 6)
    expect(at(coyote, 9, 0)).toBe(false);                 // the ogre; the spawner there alone would not stop it
    expect(at(coyote, 3, 0)).toBe(false);                 // mid-step at (3.6, 0.2): the body is on (3, 0)...
    expect(at(coyote, 4, 0)).toBe(true);                  // ...and not yet on the tile it is stepping to
    expect(at(coyote, 0, 3, { x: 0.4, y: 2.6 })).toBe(false); // the player, rounded to (0, 3)
  });

  test('when two resources share a tile the first listed decides, and odd entries are ignored', () => {
    const map = world(['.....', '.....', '.....']);
    map.resources.push(
      { type: 'Stone', x: 1, y: 1, passable: true }, { type: 'Stone Wall', x: 1, y: 1, passable: false },   // passable first: open
      { type: 'Stone Wall', x: 3, y: 1, passable: false }, { type: 'Stone', x: 3, y: 1, passable: true },   // impassable first: shut
      { type: 'Door', action: 'door', x: 2, y: 2, passable: false }, { type: 'Stone Wall', x: 2, y: 2, passable: false }, // a door first: open to passDoors only
      { type: 'Tree', x: 4, y: 0 },                                   // no `passable` at all blocks, as it always has
      null, undefined, { type: 'Nowhere' }, { type: 'Text', x: '0', y: '0', passable: false },
      { type: 'Half', x: 0.5, y: 1, passable: false }, { type: 'Outside', x: 7, y: 1, passable: false }, { type: 'Above', x: 4, y: -1, passable: false },
    );
    for (const npc of BODIES) expectSame(npc, map, [], null);
    const at = (npc, x, y) => npcFitter(npc, map.tiles, map.resources, null, null)(x, y);
    expect(at(coyote, 1, 1)).toBe(true);
    expect(at(coyote, 3, 1)).toBe(false);
    expect(at(coyote, 2, 2)).toBe(false);
    expect(at(feste, 2, 2)).toBe(true);
    expect(at(coyote, 4, 0)).toBe(false);
    expect(at(coyote, 0, 0)).toBe(true);
  });

  test('no grid, no answer', () => {
    expect(npcFitter(coyote, null, [], null, null)(0, 0)).toBe(false);
    expect(npcFitter(coyote, [], [], null, null)(0, 0)).toBe(false);
    expect(npcFitsAt(coyote, 0, 0, [], [], null, null)).toBe(false);
  });
});

describe('a route search on a grid of real size', () => {
  // 64 x 64 of grass, a wall right across it, and 2,500 other things in the resource list
  function bigWorld() {
    const map = world(Array.from({ length: 64 }, () => '.'.repeat(40) + '#' + '.'.repeat(23)));
    for (let i = 0; map.resources.length < 2564; i++) {
      const x = (i * 37) % 64, y = (i * 11 + Math.floor(i / 64)) % 64;
      if (x !== 40) map.resources.push({ type: 'Tuft', x, y, passable: true });
    }
    GlobalGridStateTilesAndResources.setTiles(map.tiles);
    GlobalGridStateTilesAndResources.setResources(map.resources);
    return map;
  }
  const enemy = (x, y, extra = {}) => {
    const npc = new NPC('e', 'Coyote', { x, y }, { action: 'attack', passable: false, validong: true, range: 30, attackrange: 1, movespeed: 5, hp: 10, maxhp: 10, state: 'roam', ...extra }, 'g1');
    mockWorld.npcs = { e: npc };
    return npc;
  };
  const timed = (fn) => { const t0 = performance.now(); const out = fn(); return { out, ms: performance.now() - t0 }; };

  test('finding no way to a player across the wall is quick (it was about a quarter of a second)', () => {
    const map = bigWorld();
    const npc = enemy(10, 32);
    mockWorld.player.position = { x: 50, y: 32 };
    const npcs = Object.values(mockWorld.npcs);
    npc.followPath(50, 32, map.tiles, map.resources, npcs, { stopShort: true }); // warm
    npc.path = null;
    const { out, ms } = timed(() => npc.followPath(50, 32, map.tiles, map.resources, npcs, { stopShort: true }));
    expect(out).toBe('moving');                       // no plan this tick (the brain gives up after three)
    expect(npc.path.steps).toEqual([]);
    expect(npc.position).toEqual({ x: 10, y: 32 });
    process.stdout.write(`a route search that finds no way, 64 x 64 with ${map.resources.length} resources: ${ms.toFixed(1)} ms\n`);
    expect(ms).toBeLessThan(60);
  });

  test('and a way that exists is still found: round the end of a wall with a gap', () => {
    const map = bigWorld();
    map.resources.splice(map.resources.findIndex((r) => r.x === 40 && r.y === 63), 1); // a gap at the bottom of the wall
    const npc = enemy(10, 32);
    mockWorld.player.position = { x: 50, y: 32 };
    const npcs = Object.values(mockWorld.npcs);
    const { out, ms } = timed(() => npc.followPath(50, 32, map.tiles, map.resources, npcs, { stopShort: true }));
    expect(out).toBe('moving');
    expect(npc.position).not.toEqual({ x: 10, y: 32 });   // it took the first step
    const last = npc.path.steps[npc.path.steps.length - 1];
    expect(Math.max(Math.abs(last.x - 50), Math.abs(last.y - 32))).toBe(1); // and the plan ends beside the player
    expect(npc.path.steps.some((s) => s.x === 40 && s.y === 63)).toBe(true); // through the gap
    process.stdout.write(`a route search round the wall: ${ms.toFixed(1)} ms\n`);
  });
});
