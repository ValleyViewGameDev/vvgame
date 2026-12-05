import GlobalGridStateTilesAndResources from '../../GridState/GlobalGridStateTilesAndResources';
import NPCsInGridManager from '../../GridState/GridStateNPCs';
import playersInGridManager from '../../GridState/PlayersInGrid';
import soundManager from '../../Sound/SoundManager';
import CombatFX from '../../Render/PixiRenderer/CombatFX';
import { createImpactEffect } from '../../VFX/VFX';
import { isWallBlocking } from '../../Utils/GridManagement';
import { npcNearestCell, npcReach, npcCentre, anchorsBeside } from '../../Utils/npcFootprint';
import { npcShotOrigin, pcChest, pcHead } from '../../Render/PixiRenderer/shotPoints';
import { npcFitter } from './npcGround';

/**
 * Sight vs. a clear swing (Utils/GridManagement.isWallBlocking, one line-of-sight rule for the
 * whole game). Walls and doors block both. Trees only block the swing: an enemy still notices
 * and chases you past a tree, but cannot hit you through one, the same as you cannot hit it.
 */
// A multi-tile enemy looks and swings from the tile of its body nearest the target (Utils/npcFootprint.js).
function canSeeTarget(npc, targetPosition) {
    return !isWallBlocking(npcNearestCell(npc, targetPosition), targetPosition);
}
function canHitTarget(npc, targetPosition) {
    return !isWallBlocking(npcNearestCell(npc, targetPosition), targetPosition, { trees: true });
}

/**
 * What an enemy writes to the server (owner 2026-12-05, after a jammed write queue showed how many
 * of these there were). Its state (roam / pursue / attack / idle) is NOT saved: it is worked out
 * again on the next tick and on every grid entry (a stored `pursue` or `attack` has no target and
 * settles into roam), and an enemy that could see the player but not reach them used to save three
 * times every four ticks, for as long as the player stood there. Steps go through the batched
 * position route (AllNPCsShared.moveOneTile), hp and death through the combat routes. What is left
 * for /save-single-npc is the HOME, and only when it really moved.
 */
function saveHome(npc, gridId) {
  const key = `${npc.homeX},${npc.homeY}`;
  if (npc.savedHome === key) return;
  npc.savedHome = key;
  // not awaited: the tick does not wait on the server (updateNPC reports its own failures)
  Promise.resolve(NPCsInGridManager.updateNPC(gridId, npc.id, { homeX: npc.homeX, homeY: npc.homeY })).catch(() => {});
}

/**
 * "No route" is remembered, so a hopeless search is not run again on every tick: a failed A* walks
 * every tile the enemy can reach, and asks about each one against the grid's whole resource list.
 * The verdict stands while the enemy, the player, the number of NPCs (a death opens a corridor) and
 * the resource list are as they were, and for NO_ROUTE_RETRY_MS at most (another NPC stepping out of
 * the way changes none of those).
 */
const NO_ROUTE_RETRY_MS = 2000;
function routeKey(npc, target, npcs, resources) {
  return `${Math.floor(npc.position.x)},${Math.floor(npc.position.y)}>${Math.floor(target.position.x)},${Math.floor(target.position.y)}|${npcs.length}|${resources?.length || 0}`;
}
function knownNoRoute(npc, key, resources) {
  const memo = npc.noRoute;
  return !!memo && memo.key === key && memo.resources === resources && Date.now() < memo.until;
}

/**
 * Track 3b (docs/audits/combat-and-npc-review-2026-10-07.md): an Enemy roams inside a LEASH
 * around a HOME tile, and the home MOVES. The first home is where the enemy first stands (its
 * layout tile, or the Spawner's spawn tile). When it gives up on the player (sight lost, the
 * chase times out, the player dies, camps or leaves) it does not walk back: it re-anchors
 * where it is and roams there, so a player can lure enemies away from a corridor, a spawner or
 * a door, and a dungeon slowly rearranges itself (it resets lazily anyway). Home rides on the
 * NPC record (homeX / homeY), like a Citizen's. No maximum drift, no drifting back (owner's
 * open points, defaulted 2026-10-09).
 */
const ENEMY_LEASH = 4; // tiles; a template may override with `leashradius` in resources.json

/**
 * The leap (the Ogre; any enemy with `leapcooldown` > 0 in resources.json, owner 2026-10-15):
 * chasing a player who is far off, with a clear line (no walls, doors or trees) to a free tile
 * beside them, it stops, vibrates for LEAP_CHARGE_MS, then leaps there in LEAP_MS. Not again
 * for `leapcooldown` seconds after landing.
 */
const LEAP_CHARGE_MS = 1000;
const LEAP_MS = 280;
const LEAP_MIN_REACH = 3;    // closer than this it just walks
const LEAP_MAX_REACH = 10;   // farther than this it walks closer first

/** The free tile beside the player the enemy can leap to in a straight, clear line, or null. */
function leapLanding(npc, target, tiles, resources, npcs) {
  const from = { x: Math.floor(npc.position.x), y: Math.floor(npc.position.y) };
  const px = Math.floor(target.position.x), py = Math.floor(target.position.y);
  const options = [];
  for (const t of anchorsBeside(npc, px, py)) {   // every anchor where its body touches the player's tile (the eight neighbours for a 1 x 1)
    if (!npc.isValidTile(t.x, t.y, tiles, resources, npcs)) continue;
    if (isWallBlocking(from, t, { trees: true })) continue;   // walls, doors and trees stop a leap
    options.push({ ...t, d: (t.x - from.x) ** 2 + (t.y - from.y) ** 2 });
  }
  options.sort((a, b) => a.d - b.d);   // the near side of the player
  return options[0] || null;
}

/** Start a leap if this enemy can and should; true when it did (the tick is spent). */
function tryLeap(npc, gridId, tiles, resources, npcs) {
  const cooldownMs = Number(npc.leapcooldown) * 1000;
  if (!(cooldownMs > 0) || npc.leaping || Date.now() < (npc.nextLeapAt || 0) || !npc.targetPC) return false;
  const far = npcReach(npc, npc.targetPC.position);
  if (far < LEAP_MIN_REACH || far > LEAP_MAX_REACH) return false;
  if (!leapLanding(npc, npc.targetPC, tiles, resources, npcs)) return false;

  npc.leaping = true;
  npc.path = null;
  npc.nextUpdateAt = Date.now() + LEAP_CHARGE_MS + LEAP_MS;   // its own clock waits out the leap
  CombatFX.enemyLeapCharge(npc.id, LEAP_CHARGE_MS);
  setTimeout(async () => {
    try {
      // the player moved during the wind-up: aim at where they are now, if still clear
      const live = Object.values(playersInGridManager.getPlayersInGrid(gridId) || {})[0];
      const liveNpcs = Object.values(NPCsInGridManager.getNPCsInGrid(gridId) || {});
      const landing = live && live.hp > 0
        ? leapLanding(npc, live, GlobalGridStateTilesAndResources.getTiles(), GlobalGridStateTilesAndResources.getResources(), liveNpcs)
        : null;
      if (!landing) return;
      if (landing.x !== Math.floor(npc.position.x)) npc.facing = landing.x > npc.position.x ? 1 : -1;
      npc.position.x = landing.x;
      npc.position.y = landing.y;
      npc.lastStepMs = LEAP_MS;          // the renderer tweens the whole leap in this time
      npc.stepStartedAt = Date.now();
      NPCsInGridManager.updateNPCPosition(npc.gridId || gridId, npc.id, { x: landing.x, y: landing.y });
      CombatFX.enemyLeapArc(npc.id, LEAP_MS);
    } catch (err) {
      console.error('Enemy leap failed:', err);
    } finally {
      setTimeout(() => {
        npc.leaping = false;
        npc.nextLeapAt = Date.now() + cooldownMs;
      }, LEAP_MS);
    }
  }, LEAP_CHARGE_MS);
  return true;
}

function enemyLeashRadius(npc) {
  const r = Number(npc.leashradius);
  return r > 0 ? r : ENEMY_LEASH;
}

function hasHome(npc) {
  return Number.isInteger(npc.homeX) && Number.isInteger(npc.homeY);
}

/**
 * The nearest tile of the enemy's own ground (its validon flags) it can walk to from here, or
 * null. A breadth-first search over what it may cross (terrainOpen), bounded so a hopeless
 * search stays cheap.
 */
const HOME_SEARCH_LIMIT = 900; // tiles visited (a 30x30 patch)
function nearestHomeGround(npc, tiles, resources) {
  const start = { x: Math.floor(npc.position.x), y: Math.floor(npc.position.y) };
  if (npc.isHomeGround(start.x, start.y, tiles)) return start;
  const open = npcFitter(npc, tiles, resources, null, null); // what npc.terrainOpen asks, for the whole flood at once
  const seen = new Set([`${start.x},${start.y}`]);
  const queue = [start];
  while (queue.length && seen.size < HOME_SEARCH_LIMIT) {
    const { x, y } = queue.shift();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
      if ((!dx && !dy) || seen.has(k)) continue;
      seen.add(k);
      if (!open(nx, ny)) continue;
      if (npc.isHomeGround(nx, ny, tiles)) return { x: nx, y: ny };
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

/**
 * Settle: a new home where the enemy stands (first sight of it, or it lost the player). It may
 * chase a player onto any ground, but it only LIVES on its own (BL-4): given up on a road or in
 * a town square, its home is the nearest tile of its own ground, and its roam walks it back.
 */
function anchorHere(npc) {
  const tiles = GlobalGridStateTilesAndResources.getTiles();
  const resources = GlobalGridStateTilesAndResources.getResources() || [];
  const spot = (npc.action === 'attack' && tiles && nearestHomeGround(npc, tiles, resources))
    || { x: Math.floor(npc.position.x), y: Math.floor(npc.position.y) };
  npc.homeX = spot.x;
  npc.homeY = spot.y;
  npc.leash = { home: { x: npc.homeX, y: npc.homeY }, radius: enemyLeashRadius(npc) };
}

/** Stop chasing and settle where it stands. */
async function giveUpAndReanchor(npc, gridId) {
  npc.state = 'roam';
  npc.pursueTimerStart = null;
  npc.targetPC = null;
  npc.path = null;
  npc.noRoute = null;
  anchorHere(npc);
  saveHome(npc, gridId);
}

async function handleEnemyBehavior(gridId, TILE_SIZE) {
  //console.log(`🐺 NPC ${this.id} handling enemy behavior on grid ${gridId}.`);
  const tiles = GlobalGridStateTilesAndResources.getTiles();
  const resources = GlobalGridStateTilesAndResources.getResources();
  const npcs = Object.values(NPCsInGridManager.getNPCsInGrid(gridId) || {});
  // Single-PC store: the only PC on the grid is the local player (if present)
  const localPC = Object.values(playersInGridManager.getPlayersInGrid(gridId) || {})[0] || null;

  // First tick on this grid: the tile it stands on is its home (saved); a home it came with is the saved one
  if (!hasHome(this)) { anchorHere(this); saveHome(this, gridId); }
  else {
    if (!this.leash) this.leash = { home: { x: this.homeX, y: this.homeY }, radius: enemyLeashRadius(this) };
    if (this.savedHome === undefined) this.savedHome = `${this.homeX},${this.homeY}`;
  }

  // No state, or `idle` (how a pursuit with no route ends, below): start again from roam. With the
  // player still in sight that is straight back to pursue, a few lines down.
  if (!this.state || this.state === 'idle') this.state = 'roam';
 
  if (this.leaping) return; // mid-leap (wind-up or flight): the leap's own timers finish it

  // Check whether the PC is visible at the start of any state (immediate reaction)
  const pcVisibleInRange = !!localPC &&
    localPC.hp > 0 &&
    getDistance(npcNearestCell(this, localPC.position), localPC.position) <= this.range &&
    canSeeTarget(this, localPC.position);

  // If we see the PC and we're not already pursuing/attacking, immediately react
  if (pcVisibleInRange && this.state === 'roam') {
    if (!this.noRoute) console.log(`⚡ NPC ${this.id} spotted PC ${localPC.username}! Entering pursue state.`);
    this.targetPC = localPC;
    this.state = 'pursue';
    this.pursueTimerStart = null;
    return; // Skip the rest of the state processing
  }
 
  switch (this.state) {

    case 'idle': {
      // Idle is ONLY used to get unstuck - always transitions to roam, never back to idle
      this.pursueTimerStart = null; // Clear pursuit timer
      await this.handleIdleState(tiles, resources, npcs, 2, async () => {
        // After idle, always go to roam (never back to idle)
        this.state = 'roam';
        this.targetPC = null;
      });
      break;
    }

    case 'pursue': {
      this.targetPC = refreshTarget(this.targetPC, localPC); // Refresh position from latest state
      if (!this.targetPC || this.targetPC.hp <= 0 || this.targetPC.iscamping) {
        await giveUpAndReanchor(this, gridId);
        break;
      }

      // Lost sight of the player: settle here (a new home, not the old one)
      if (!canSeeTarget(this, this.targetPC.position)) {
        await giveUpAndReanchor(this, gridId);
        break;
      }
      
      // Check if already in attack range AND can see target before pursuing
      const currentDistance = npcReach(this, this.targetPC.position);
      if (currentDistance <= this.attackrange) {
        // Verify a clear swing before switching to attack
        if (canHitTarget(this, this.targetPC.position)) {
          this.state = 'attack';
          this.noRoute = null;
          performAttack.call(this, gridId, TILE_SIZE); // no dead tick between arriving and swinging
          break;
        }
      }
      if (!this.pursueTimerStart) this.pursueTimerStart = Date.now();
      const timeSincePursueStart = Date.now() - this.pursueTimerStart;
      const distance = getDistance(npcNearestCell(this, this.targetPC.position), this.targetPC.position);
      // Give up if: 
      // 1. Target is too far AND we've been chasing for a while, OR
      // 2. We can't see the target anymore (behind wall)
      if (distance > this.range * 2 && timeSincePursueStart > 5000) {
        await giveUpAndReanchor(this, gridId); // the chase timed out: settle where it gave up
        break;
      }

      // Chase along an A* path (AllNPCsShared.followPath: the NPC's own terrain, no corner
      // cutting, never onto the player's or another NPC's tile), ending beside the player.
      // A single greedy step toward the player stalled whenever that one direction was
      // blocked (a rock on the diagonal's corner), leaving the enemy unable to reach a player
      // who could still hit it.
      const handlePursueWithLineOfSight = async () => {
        // Check if already in attack range AND can hit target BEFORE attempting to move
        const distanceToPlayer = npcReach(this, this.targetPC.position);
        if (distanceToPlayer <= this.attackrange) {
          if (canHitTarget(this, this.targetPC.position)) {
            this.state = 'attack';
            this.noRoute = null;
            performAttack.call(this, gridId, TILE_SIZE);
            return;
          }
        }

        // Far off and in the clear: the Ogre leaps to the player instead of walking
        if (tryLeap(this, gridId, tiles, resources, npcs)) return;

        // The pursuit ends in `idle` when there is no way to the player; the next tick starts again
        // from roam (top of this function). Nothing is saved: none of this outlives the page.
        const noRoute = () => { this.state = 'idle'; this.stuckCounter = 0; this.path = null; };
        const key = routeKey(this, this.targetPC, npcs, resources);
        if (knownNoRoute(this, key, resources)) { noRoute(); return; }

        const before = { x: Math.floor(this.position.x), y: Math.floor(this.position.y) };
        const result = this.followPath(
          Math.floor(this.targetPC.position.x), Math.floor(this.targetPC.position.y),
          tiles, resources, npcs, { stopShort: true }
        );
        const moved = Math.floor(this.position.x) !== before.x || Math.floor(this.position.y) !== before.y;
        if (moved) { this.stuckCounter = 0; this.noRoute = null; return; }
        if (result === 'arrived') return; // beside the player, waiting on a clear swing

        // No route this tick (or none at all): after a few tries, give this pair of tiles up for a
        // while. A verdict that ran out and still holds on the first try is taken at once.
        if (!this.stuckCounter) this.stuckCounter = 0;
        this.stuckCounter++;
        if (result === 'blocked' || this.stuckCounter >= 3 || this.noRoute?.key === key) {
          if (!this.noRoute) console.log(`NPC ${this.id} has no route to ${this.targetPC?.username}.`);
          this.noRoute = { key, resources, until: Date.now() + NO_ROUTE_RETRY_MS };
          noRoute();
        }
      };

      await handlePursueWithLineOfSight();
      break;
    }

    case 'attack': {
      this.targetPC = refreshTarget(this.targetPC, localPC); // Refresh position from latest state

      if (!this.targetPC || this.targetPC.hp <= 0 || this.targetPC.iscamping) {
        await giveUpAndReanchor(this, gridId); // gone, dead or camping
        break;
      }
      const distanceToTarget = npcReach(this, this.targetPC.position);
      if (distanceToTarget > this.attackrange) {
        //console.log(`PC ${this.targetPC.username} moved out of attack range. Returning to 'pursue' state.`);
        this.state = 'pursue';
        break;
      }
      
      // Check for a clear swing (walls, doors, trees) before attacking
      if (!canHitTarget(this, this.targetPC.position)) {
        this.state = 'pursue';
        break;
      }
 
      performAttack.call(this, gridId, TILE_SIZE);
      break;
    }

    case 'roam': {
      this.pursueTimerStart = null;
      const here = { x: Math.floor(this.position.x), y: Math.floor(this.position.y) };
      if (Math.max(Math.abs(here.x - this.leash.home.x), Math.abs(here.y - this.leash.home.y)) > this.leash.radius) {
        anchorHere(this); // drifted out: this is home now (saved only if it is a different tile)
        saveHome(this, gridId);
      }
      // Off its own ground (it gave up a chase on a road, or a home saved before BL-4): walk
      // home first. A home that is itself off its ground is re-picked; no route, roam as before.
      if (!this.isHomeGround(here.x, here.y, tiles)) {
        if (!this.isHomeGround(this.leash.home.x, this.leash.home.y, tiles)) {
          anchorHere(this);
          saveHome(this, gridId);
        }
        if (this.isHomeGround(this.leash.home.x, this.leash.home.y, tiles)
          && this.followPath(this.leash.home.x, this.leash.home.y, tiles, resources, npcs) === 'moving') break;
      }
      await this.handleRoamState(tiles, resources, npcs, () => {
        // Don't change state - stay in roam
        // This callback is called after roam completes, but we just continue roaming
      });
      break;
    }

    default: {
      console.warn(`Unhandled state: ${this.state}`);
      break;
    }
  }
}

/**
 * Re-read the current target from the store so position/hp are fresh.
 * Returns null if the target is no longer the PC on this grid.
 */
function refreshTarget(targetPC, localPC) {
  if (!targetPC || !localPC) return null;
  return localPC.playerId === targetPC.playerId ? localPC : null;
}

/**
 * Calculates the Euclidean distance between two points (sight range).
 */
function getDistance(pos1, pos2) {
  return Math.sqrt((pos1.x - pos2.x) ** 2 + (pos1.y - pos2.y) ** 2);
}

/**
 * The swing (docs/audits/combat-and-npc-review-2026-10-07.md, Track 1.6): a short wind-up on
 * the sprite, then the roll resolves, provided the enemy is still attacking a live target in
 * reach. Called on the tick the enemy enters `attack` and on every attack tick after.
 */
// Enemies swing on their own clock: `attackinterval` seconds (resources.json; docs/tuning.md 5d),
// not once per movement step, so a fast walker is not a fast hitter. Without the column an enemy
// keeps the old rate (one swing per step). A tick that arrives early pulls the next tick forward
// to the moment the swing is due.
function attackIntervalMs(npc) {
  const s = Number(npc.attackinterval);
  return s > 0 ? s * 1000 : npc.stepMs;
}

// An attacking enemy always faces the player (owner 2026-11-12): on each swing (and again when the
// blow or shot leaves, in case the player crossed over during the wind-up) its facing turns toward
// the player's side of its body. The renderer flips the art from `facing` as it does for a step
// (and `noFlip` art still never flips). Only a change re-renders; facing is not saved.
function faceTarget(npc, gridId, targetPosition) {
  if (!targetPosition) return;
  const dx = targetPosition.x - npcCentre(npc).x;
  if (Math.abs(dx) < 0.5) return; // straight above or below: keep the way it faces
  const want = dx > 0 ? 1 : -1;
  if (npc.facing === want) return;
  npc.facing = want;
  NPCsInGridManager.syncReact(npc.gridId || gridId);
}

function performAttack(gridId, TILE_SIZE) {
  if (this.swingPending) return;
  const now = Date.now();
  if (now < (this.nextAttackAt || 0)) {
    this.nextUpdateAt = Math.min(this.nextUpdateAt || Infinity, this.nextAttackAt);
    return;
  }
  this.nextAttackAt = now + attackIntervalMs(this);
  this.swingPending = true;
  faceTarget(this, gridId, this.targetPC?.position);
  const hitMs = CombatFX.enemyWindup(this.id, this.targetPC?.position, this) || CombatFX.FX.WINDUP_MS; // a rigged enemy's clip says when its blow lands
  CombatFX.engageEnemy(this.id, this.hp, this.maxhp);
  setTimeout(() => {
    this.swingPending = false;
    const target = this.targetPC;
    if (this.state !== 'attack' || !target || target.hp <= 0 || target.iscamping) return;
    // Re-read the live PC: it may have stepped away during the wind-up
    const live = Object.values(playersInGridManager.getPlayersInGrid(gridId) || {})[0];
    if (!live || live.playerId !== target.playerId) return;
    if (npcReach(this, live.position) > this.attackrange || !canHitTarget(this, live.position)) return;
    faceTarget(this, gridId, live.position);

    const attackRoll = Math.floor(Math.random() * 20) + 1;
    const isAHit = attackRoll + (this.attackbonus || 0) >= (live.armorclass || 0);
    const damage = isAHit ? Math.floor(Math.random() * 6) + 1 + (this.damage || 0) : 0;
    const land = () => {
      const pc = Object.values(playersInGridManager.getPlayersInGrid(gridId) || {})[0];
      if (!pc || pc.hp <= 0) return;
      if (!isAHit) { CombatFX.text(pc.position.x, pc.position.y, 'miss', 'miss', pcHead(pc.position)); return; }
      const newHP = Math.max(0, pc.hp - damage);
      CombatFX.playerHit();
      const body = npcCentre(this);
      createImpactEffect(pc.position.x, pc.position.y, body.x, body.y, this.projectile); // the Spider's hit splashes black
      CombatFX.text(pc.position.x, pc.position.y, `-${damage}`, 'player', pcHead(pc.position));
      soundManager.playSFX('take_damage');
      playersInGridManager.updatePC(gridId, pc.playerId, { hp: newHP, lastUpdated: Date.now() });
      if (newHP <= 0) playersInGridManager.flushAfterTransaction(); // death is worth saving now
    };
    // A ranged enemy's shot flies to the player in its own look (resources.json `projectile`:
    // arrow, fireball, fireball-small, blob, lightning); `none` is a melee enemy with reach (the Ogre's 2):
    // its blow lands at once, as a melee blow beside the player does
    const shot = this.projectile || 'arrow';
    if (shot !== 'none' && npcReach(this, live.position) > 1) {
      // it leaves the enemy's `shotFrom` (the Demon's mouth) and flies at the player's chest (shotPoints.js)
      const from = npcShotOrigin(this);
      const to = pcChest(live.position);
      CombatFX.projectile(from.x, from.y, to.x, to.y, land, shot, isAHit); // a miss: no strike effect
    } else land();
  }, hitMs);
}


export function attachEnemyBehavior(NPC) {
  NPC.prototype.handleEnemyBehavior = handleEnemyBehavior;
}