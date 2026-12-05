/**
 * What an enemy writes to the server (NPCEnemyBehavior.js saveHome, owner 2026-12-05): its home, when
 * the home moves, and nothing else. Its state is not saved, and "no route to the player" is
 * remembered so the search is not run again on every tick. The real NPC class and the real enemy
 * brain, on small maps. Run: npx react-scripts test --watchAll=false enemySaves
 */
import NPC from './AllNPCsShared';
import NPCsInGridManager from '../../GridState/GridStateNPCs';
import GlobalGridStateTilesAndResources from '../../GridState/GlobalGridStateTilesAndResources';

const mockWorld = { npcs: {}, player: null };

jest.mock('../../GridState/GridStateNPCs', () => ({ __esModule: true, default: {
  updateNPCPosition: jest.fn(), updateNPC: jest.fn(async () => {}), getNPCsInGrid: () => mockWorld.npcs, syncReact: jest.fn(),
} }));
jest.mock('../../GridState/PlayersInGrid', () => ({ __esModule: true, default: {
  getLocalRecord: () => mockWorld.player, getPlayersInGrid: () => ({ p1: mockWorld.player }), updatePC: jest.fn(), flushAfterTransaction: jest.fn(),
} }));
jest.mock('../../Utils/TuningManager', () => ({
  getMasterResources: () => [{ type: 'g', category: 'tile', passable: true }, { type: 'd', category: 'tile', passable: true }, { type: 'w', category: 'tile', passable: false }],
  getGlobalTuning: () => ({ tileHazards: { l: true } }),
}));
jest.mock('../Doors/Doors.js', () => ({ checkDoorAccess: () => ({ hasAccess: false }) }));
jest.mock('../../Utils/worldHelpers', () => ({ calculateDistance: (a, b) => Math.hypot(a.x - b.x, a.y - b.y) }));
jest.mock('../../Utils/GridManagement', () => ({ isWallBlocking: () => false })); // it always sees the player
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

/** A map from rows of text: '.' grass (the enemy's own ground), ':' dirt (a road: walkable, not its own), '#' a wall. */
function world(rows) {
  const tiles = rows.map((r) => [...r].map((c) => (c === ':' ? 'd' : 'g')));
  const resources = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') resources.push({ type: 'Stone Wall', x, y, passable: false }); }));
  GlobalGridStateTilesAndResources.setTiles(tiles);
  GlobalGridStateTilesAndResources.setResources(resources);
  return { tiles, resources };
}
const enemy = (x, y, extra = {}) => {
  const npc = new NPC('e', 'Coyote', { x, y }, {
    action: 'attack', symbol: 'C', passable: false, validong: true, range: 30, attackrange: 1, movespeed: 5, hp: 100, maxhp: 100, state: 'idle', ...extra,
  }, 'g1');
  mockWorld.npcs = { e: npc };
  return npc;
};
async function run(npc, ticks, each = () => {}) {
  for (let i = 0; i < ticks; i++) { await npc.handleEnemyBehavior('g1', 45); each(npc); }
}
const saves = () => NPCsInGridManager.updateNPC.mock.calls;
const at = (npc) => ({ x: npc.position.x, y: npc.position.y });

let now;
beforeEach(() => {
  now = 1000000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(console, 'log').mockImplementation(() => {});
  NPCsInGridManager.updateNPC.mockClear();
  mockWorld.player = { playerId: 'p1', username: 'tester', hp: 100000, armorclass: 99, position: { x: 0, y: 0 } };
});
afterEach(() => jest.restoreAllMocks());

const WALLED_OFF = [
  '.....#.....',
  '.....#.....',
  '.....#.....',
];

describe('an enemy that sees the player and cannot reach them', () => {
  test('saves its first home once, and none of its changes of mind', async () => {
    world(WALLED_OFF);
    const npc = enemy(1, 1);
    mockWorld.player.position = { x: 9, y: 1 };
    const seen = new Set();
    await run(npc, 60, (n) => seen.add(n.state));
    expect([...seen].sort()).toEqual(['idle', 'pursue']);   // it did keep changing its mind
    expect(saves()).toEqual([['g1', 'e', { homeX: 1, homeY: 1 }]]);
    expect(at(npc)).toEqual({ x: 1, y: 1 });                 // and stood where it was, as before
  });

  test('searches for a route three times, then not again until something changes or two seconds pass', async () => {
    world(WALLED_OFF);
    const npc = enemy(1, 1);
    mockWorld.player.position = { x: 9, y: 1 };
    const search = jest.spyOn(npc, 'followPath');
    await run(npc, 60);
    expect(search).toHaveBeenCalledTimes(3);
    now += 2001;
    await run(npc, 60);
    expect(search).toHaveBeenCalledTimes(4);                 // one look was enough the second time
    mockWorld.player.position = { x: 9, y: 2 };              // the player took a step: look again
    await run(npc, 4);
    expect(search.mock.calls.length).toBeGreaterThan(4);
    expect(saves()).toHaveLength(1);
  });

  test('goes for the player as soon as they step to where it can get at them', async () => {
    world(WALLED_OFF);
    const npc = enemy(1, 1);
    mockWorld.player.position = { x: 9, y: 1 };
    await run(npc, 20);
    mockWorld.player.position = { x: 4, y: 1 };              // over the wall, on its side
    await run(npc, 2);
    expect(at(npc)).toEqual({ x: 2, y: 1 });
    await run(npc, 3);
    expect(npc.state).toBe('attack');
    expect(saves()).toHaveLength(1);
  });
});

describe('a chase', () => {
  test('spotting, chasing and attacking save nothing', async () => {
    world(['...........', '...........', '...........']);
    const npc = enemy(1, 1);
    mockWorld.player.position = { x: 9, y: 1 };
    await run(npc, 12);
    expect(npc.state).toBe('attack');
    expect(at(npc)).toEqual({ x: 8, y: 1 });
    expect(saves()).toEqual([['g1', 'e', { homeX: 1, homeY: 1 }]]);
  });

  test('giving up settles a new home where it stands, and saves that once', async () => {
    world(['...........', '...........', '...........']);
    const npc = enemy(1, 1);
    mockWorld.player.position = { x: 9, y: 1 };
    await run(npc, 12);
    mockWorld.player.hp = 0;                                 // the player died
    await run(npc, 1);
    expect(npc.state).toBe('roam');
    expect(saves()).toEqual([['g1', 'e', { homeX: 1, homeY: 1 }], ['g1', 'e', { homeX: 8, homeY: 1 }]]);
    await run(npc, 5);
    expect(saves()).toHaveLength(2);
  });
});

describe('an enemy that came with a home', () => {
  test('saves nothing for a stored state that means nothing now (idle, pursue or attack)', async () => {
    for (const state of ['idle', 'pursue', 'attack', undefined]) {
      world(['.....', '.....', '.....']);
      const npc = enemy(2, 1, { state, homeX: 2, homeY: 1 });
      mockWorld.player.hp = 0;                               // nobody to chase
      await run(npc, 3);
      expect(npc.state).toBe('roam');
      expect(saves()).toHaveLength(0);
    }
  });

  test('walking back to a home off the road saves that home once, not on every step', async () => {
    world(['.::::::::::', '.::::::::::', '.::::::::::']);
    const npc = enemy(8, 1);                                 // it first stands on the road, seven tiles from its ground
    mockWorld.player.hp = 0;
    await run(npc, 4);
    expect(saves()).toHaveLength(1);
    expect(saves()[0][2].homeX).toBe(0);
    expect(npc.position.x).toBeLessThan(8);                  // on its way
  });
});
