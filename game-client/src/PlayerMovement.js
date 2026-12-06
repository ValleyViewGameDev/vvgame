import { npcOnTile } from './Utils/npcFootprint';
import playersInGridManager from './GridState/PlayersInGrid';
import { burnTick } from './GameFeatures/Combat/tileHazards';
import NPCsInGridManager from './GridState/GridStateNPCs';
import GlobalGridStateTilesAndResources from './GridState/GlobalGridStateTilesAndResources';
import FloatingTextManager from "./UI/FloatingText";
import { handleTransitSignpost, canTravel } from './GameFeatures/Transit/Transit';
import { prefetchNeighbour } from './Utils/GridPrefetch';
import WorldRing from './World/WorldRing';
import { isSeamlessWorldOn } from './World/seamlessWorld';
import locationChangeManager from './Utils/LocationChangeManager';
import PixiCamera from './Render/PixiRenderer/PixiCamera';
import { buildPassability, findPath, findPathToAny } from './Utils/Pathfinding';
import { WORLD_AREA, offGrid, gridOf, crossingOf, rebase, ringNpcs, buildWorldPassability } from './World/worldRoute';

// Render-only animation state for interpolated player positions (used by rendering components)
const renderPositions = {};

// Track currently pressed keys for diagonal movement
const pressedKeys = new Set();

// Define modifier keys that should be ignored for movement
const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock'];

// Movement speed: one tile per MOVEMENT_STEP_MS while a direction key is held.
// 90 ms = ~11 tiles/s. Must equal PC_ANIMATION_DURATION_MS (RenderAnimatePosition.js) so
// steps glide into each other. Tune here only.
const MOVEMENT_STEP_MS = 90;
// A tap of a key moves exactly one tile: the second step of a press only comes once the key
// has been held this long (an OS-style initial repeat delay), after which steps run at
// MOVEMENT_STEP_MS. Queued walks (tap-to-walk) are not presses and never wait.
const HOLD_REPEAT_DELAY_MS = 220;

const DIRECTIONS = {
  // Arrow keys
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  // WASD keys
  w: { dx: 0, dy: -1 }, W: { dx: 0, dy: -1 },
  s: { dx: 0, dy: 1 },  S: { dx: 0, dy: 1 },
  a: { dx: -1, dy: 0 }, A: { dx: -1, dy: 0 },
  d: { dx: 1, dy: 0 },  D: { dx: 1, dy: 0 },
  // Numpad cardinal directions (uses event.code)
  Numpad8: { dx: 0, dy: -1 },
  Numpad2: { dx: 0, dy: 1 },
  Numpad4: { dx: -1, dy: 0 },
  Numpad6: { dx: 1, dy: 0 },
  // Numpad diagonals (uses event.code)
  Numpad7: { dx: -1, dy: -1 },
  Numpad9: { dx: 1, dy: -1 },
  Numpad1: { dx: -1, dy: 1 },
  Numpad3: { dx: 1, dy: 1 },
};

/**
 * HELD-KEY MOVEMENT LOOP (docs/audits/client-review-2026-10-03.md §2.2, §2.5 D)
 *
 * The old code stepped once per `keydown` event, so a held key moved once, then waited out
 * the OS key-repeat delay, then moved at the OS repeat rate. Now `keydown` records the key and
 * takes the first step immediately; a requestAnimationFrame loop keeps stepping every
 * MOVEMENT_STEP_MS for as long as any direction key is down, and stops itself when none is.
 * App.js refreshes `movementContext` (player, setters, strings) whenever its state changes so
 * the loop never acts on a stale player.
 */
let movementContext = null;
let loopTimer = null;       // setTimeout handle: timers keep their cadence when rAF is throttled
let moveInFlight = false;
let lastMovementTime = 0;
let keyStepsThisPress = 0;  // keyboard steps since the first direction key went down
const LOOP_POLL_MS = 8;

/**
 * TAP-TO-WALK (docs/audits/client-review-2026-10-03.md §2.5 D)
 * `walkTo(col, row)` plans a path (Utils/Pathfinding.js) and queues its steps; the same
 * loop that serves held keys then takes one queued step per MOVEMENT_STEP_MS. A direction
 * key, a modal, a zoom-out, a grid change or a new tap cancels the walk. A step that is
 * refused mid-walk (an NPC wandered into the way) re-plans once from where the player is.
 */
let pathQueue = [];
let pathGoal = null;
let pathReplanned = false;
let pathCrossDelta = null;  // set when the tap was beyond an edge: the final step crosses it
let pathArrive = null;      // called once when the walk completes (not when it is cancelled)
let pathGoalOpts = {};      // findPath options of the current walk, reused by a re-plan
let pathUntil = null;       // a walk's own test, asked after each step: true ends it there, as an arrival
// The seamless world (World/WorldRing, World/worldRoute.js). A walk is ONE route across the grids drawn
// around this one: its steps are in this grid's numbers and may run past 0..63. A step that does is a
// crossing; `afterCross` holds the rest of the route ({ steps, goal, dc, dr, at }) while the crossing runs,
// and `continueAfterCrossing` takes it up again in the next grid's numbers.
// When there is no ring to plan over, a tap beyond an edge is the older walk: to the nearest edge tile,
// then across. `pathBeyond` is where that tap pointed, and `afterCross` then holds only { goal }.
let pathBeyond = null;
let afterCross = null;
let crossWaitSince = 0;          // when a route first had to wait at a border (the last crossing still being confirmed)
const CROSS_WAIT_MS = 6000;      // ... and how long it waits before the walk is dropped
const CROSS_POLL_MS = 40;
const AFTER_CROSS_MAX_MS = 10000; // a route held longer than this was for a crossing that never happened

// The player's FACING (docs/avatar-plan.md D1): 1 = as drawn (turned a little to the viewer's
// right), -1 = mirrored. Set by every horizontal step here and by an interaction (facing the NPC
// you talk to); the PC renderer reads it, so it never guesses from render positions (a guess from
// position deltas flickered at the start of every step, when the logical tile jumps ahead of the
// tween). Diagonal and vertical steps leave it alone.
let playerFacing = 1;
const facingListeners = new Set();
export function getPlayerFacing() { return playerFacing; }
export function setPlayerFacing(dir) {
  if ((dir !== 1 && dir !== -1) || dir === playerFacing) return;
  playerFacing = dir;
  for (const fn of facingListeners) fn(dir);
}
/**
 * Hear every change of facing. The board's player sprite needs it: a turn made while standing
 * still (facing an NPC) moves nothing, so no render pass follows it on its own, and the figure
 * used to stay as it was until something unrelated redrew it. Returns the unsubscribe.
 */
export function onPlayerFacingChange(fn) { facingListeners.add(fn); return () => facingListeners.delete(fn); }
// Whether the player's last step went left or right (a diagonal counts) rather than straight up
// or down the board: a figure strides and swings its arms going sideways, and only steps its feet
// going up or down (Render/PixiRenderer/walking.js).
let playerSideways = true;
export function isPlayerWalkingSideways() { return playerSideways; }
/** The tile the player stands on right now ({ x, y } from the live grid state), or null. */
export function getPlayerTile() { return currentPosition(); }
/**
 * Face a tile (an NPC you tap or talk to): left of the player = mirrored, right = as drawn, same
 * column = unchanged. Measured from where the player STANDS (the live grid state): the player
 * record's `location.x` is only the last saved tile, and judging from it turned the figure the
 * wrong way, or not at all, whenever the player had walked since (owner's report 2026-11-10).
 */
export function facePlayerToward(col) {
  const here = currentPosition();
  const x = here ? here.x : movementContext?.currentPlayer?.location?.x;
  if (x == null || col == null) return;
  const d = Math.sign(Math.floor(col) - Math.round(x));
  if (d) setPlayerFacing(d);
}

export function setMovementContext(context) {
  movementContext = context;
}

function hasDirectionPressed() {
  for (const key of pressedKeys) if (DIRECTIONS[key]) return true;
  return false;
}

function stopLoop() {
  if (loopTimer) clearTimeout(loopTimer);
  loopTimer = null;
}

function clearPath() {
  pathQueue = [];
  pathGoal = null;
  pathReplanned = false;
  pathCrossDelta = null;
  pathArrive = null;
  pathUntil = null;
  pathBeyond = null;
  crossWaitSince = 0;
}

/**
 * The crossing a step off the edge would be, when it can be SEAMLESS: the next grid is loaded in the
 * ring around this one (World/WorldRing) and the player may travel there. { travel, next } or null.
 * Null leaves the edge step to the signpost-style crossing, which stops movement first.
 */
function seamlessNeighbour(currentPlayer, targetX, targetY) {
  if (!isSeamlessWorldOn()) return null;
  const gridCoord = currentPlayer?.location?.gridCoord ?? GlobalGridStateTilesAndResources.getGridMeta()?.gridCoord;
  if (gridCoord == null) return null;
  if (!currentPlayer.skills?.some((item) => item.type === 'Horse' && item.quantity > 0)) return null; // edge travel needs a Horse: the transit handler says so
  const travel = canTravel(gridCoord, targetX < 0 ? 'W' : targetX > 63 ? 'E' : targetY < 0 ? 'N' : 'S');
  if (!travel.ok || travel.snapshot) return null;
  const next = WorldRing.entryFor(travel.gridCoord);
  return next?.ready && next.bundle ? { travel, next } : null;
}

/**
 * A seamless crossing just moved the player `dc` grids east and `dr` grids south (GridManagement). A
 * tap that pointed into the grid now entered is walked on to; a held key needs nothing, the loop
 * never stopped.
 */
export function continueAfterCrossing(dc, dr) {
  const held = afterCross;
  afterCross = null;
  if (!held || hasDirectionPressed()) return;
  if (!held.steps) { walkTo(held.goal.x - dc * 64, held.goal.y - dr * 64); return; } // the older walk: plan again from here
  // The rest of a route: the same tiles, in the numbers of the grid now lived in. Not this crossing's
  // route (it was refused, and another came since) or too old to mean anything: dropped.
  if (held.dc !== dc || held.dr !== dr || Date.now() - held.at > AFTER_CROSS_MAX_MS) return;
  clearPath();
  pathQueue = rebase(held.steps, dc, dr);
  pathGoal = held.goal && pathQueue.length ? rebase([held.goal], dc, dr)[0] : null;
  pathGoalOpts = {};
  if (pathQueue.length && !loopTimer) loopTick();
}

/** The walk reached its goal: tell whoever asked for it (after React has the final position). */
function fireArrive() {
  const cb = pathArrive;
  pathArrive = null;
  pathUntil = null;
  if (!cb) return;
  playersInGridManager.flushReactSync();
  try { cb(); } catch (err) { console.error('Error in walk arrival handler:', err); }
}

/** Forget every held key and queued walk, stop stepping (modal, zoom out, grid change, blur). */
export function stopMovement() {
  pressedKeys.clear();
  clearPath();
  afterCross = null;
  stopLoop();
  keyStepsThisPress = 0;
  playersInGridManager.flushReactSync();
}

export function isWalking() {
  return pathQueue.length > 0;
}

function currentPosition() {
  const ctx = movementContext;
  if (!ctx?.currentPlayer?._id || !ctx.currentPlayer.location?.g) return null;
  return playersInGridManager.getPlayerPosition(ctx.currentPlayer.location.g, String(ctx.currentPlayer._id));
}

/** A route inside the live grid. */
function planLocal(goal, opts) {
  const ctx = movementContext;
  const from = currentPosition();
  if (!ctx || !from) return [];
  const gridId = ctx.currentPlayer.location.g;
  const passable = buildPassability({
    tiles: GlobalGridStateTilesAndResources.getTiles(),
    resources: GlobalGridStateTilesAndResources.getResources(),
    npcs: NPCsInGridManager.getNPCsInGrid(gridId),
    masterResources: ctx.masterResources,
    currentPlayer: ctx.currentPlayer,
  });
  if (opts?.spots) return findPathToAny(from, goal, opts.spots, passable); // the nearest of a set of tiles
  return findPath(from, goal, passable, opts);
}

/**
 * A route across the live grid and the grids drawn around it (World/worldRoute.js), to a tile in this
 * grid's numbers (past 0..63 for a tile in another grid). The steps, [] when there is no way, or NULL
 * when there is nothing to plan over: the seamless world is off, there is no ring, the player has no
 * Horse (a crossing needs one), or the grid the tile is in is not one of the ring's.
 * A ring grid counts once its ground is known. The grid just walked out of has that at once but its
 * bundle a moment later: the walk waits at the border for it (loopTick) rather than not being planned.
 */
function planWorld(goal) {
  const ctx = movementContext;
  const from = currentPosition();
  if (!ctx || !from || !isSeamlessWorldOn() || !WorldRing.hasRing()) return null;
  if (!ctx.currentPlayer.skills?.some((item) => item.type === 'Horse' && item.quantity > 0)) return null;
  const grids = WorldRing.getEntries()
    .filter((e) => e.ready && (e.dc || e.dr) && Math.abs(e.dc) <= 1 && Math.abs(e.dr) <= 1 && !e.refused && (e.bundle || !e.failedAt))
    .map((e) => ({ dc: e.dc, dr: e.dr, tiles: e.tiles, resources: e.resources, npcs: ringNpcs(e.npcs, ctx.masterResources) }));
  const dc = gridOf(goal.x), dr = gridOf(goal.y);
  if (!grids.length || ((dc || dr) && !grids.some((g) => g.dc === dc && g.dr === dr))) return null;
  grids.push({
    dc: 0, dr: 0,
    tiles: GlobalGridStateTilesAndResources.getTiles(),
    resources: GlobalGridStateTilesAndResources.getResources(),
    npcs: NPCsInGridManager.getNPCsInGrid(ctx.currentPlayer.location.g),
  });
  const passable = buildWorldPassability(grids, { masterResources: ctx.masterResources, currentPlayer: ctx.currentPlayer });
  return findPath(from, goal, passable, { area: WORLD_AREA });
}

/**
 * The route a walk takes: inside this grid when there is one; otherwise, for a plain walk to a tile,
 * round by the grids drawn beside it (a river here whose bridge is in the next grid). A walk UP TO
 * something (an NPC, an enemy, a building: `noWorld`) stays in its grid.
 */
function planPath(goal, opts) {
  const local = offGrid(goal) ? [] : planLocal(goal, opts);
  if (local.length || opts?.noWorld || opts?.stopShort || opts?.beside || opts?.spots) return local;
  return planWorld(goal) || [];
}

/**
 * Walk to a tile (or next to it when it is blocked). Returns the number of steps queued;
 * 0 means already there or unreachable, -1 means handled (an edge crossing, or an
 * `onArrive` walk that was already at its goal).
 *
 * options.stopShort  never step onto the goal tile, stop on a neighbour (tapping an NPC)
 * options.beside     with stopShort: stop to the goal's left or right, in its row (Pathfinding.js)
 * options.onArrive   called once when the walk completes; dropped if it is cancelled
 * options.spots      [{x, y}]: walk to the NEAREST of these tiles instead (the tiles an enemy can be
 *                    struck from); (col, row) is then only what the route heads for
 * options.until      () => boolean, asked after each step: true ends the walk there, as an arrival
 *                    (the enemy walked into reach on its way to the player)
 */
export function walkTo(col, row, { stopShort = false, beside = false, onArrive = null, spots = null, until = null } = {}) {
  const ctx = movementContext;
  if (!ctx?.currentPlayer) return 0;
  if (ctx.currentPlayer.iscamping) {
    const pos = currentPosition();
    if (pos) FloatingTextManager.addFloatingText(32, pos.x, pos.y, ctx.TILE_SIZE);
    return 0;
  }
  pressedKeys.clear(); // a tap replaces any held key
  clearPath();
  afterCross = null;

  const noWorld = !!(stopShort || beside || spots || onArrive || until); // a walk up to something stays in its grid
  const beyond = (col < 0 || col > 63 || row < 0 || row > 63) ? { x: col, y: row } : null; // where the tap really pointed

  // A tap into a grid drawn beside this one (the seamless world): one route, across the borders
  // wherever the way is. Each step off an edge is a crossing; the rest of the route follows it over.
  if (beyond && !noWorld) {
    const route = planWorld(beyond);
    if (route) {
      pathQueue = route;
      pathGoal = route.length ? beyond : null;
      pathGoalOpts = {};
      if (route.length && !loopTimer) loopTick();
      return route.length;
    }
  }

  // Otherwise a tap beyond an edge: walk to the nearest edge tile, then step across in the direction
  // of the larger overshoot (the transit rules decide whether the crossing happens)
  let cross = null;
  if (col < 0 || col > 63 || row < 0 || row > 63) {
    const dx = col < 0 ? col : col > 63 ? col - 63 : 0;
    const dy = row < 0 ? row : row > 63 ? row - 63 : 0;
    cross = Math.abs(dx) >= Math.abs(dy) ? { dx: Math.sign(dx), dy: 0 } : { dx: 0, dy: Math.sign(dy) };
    col = Math.max(0, Math.min(63, col));
    row = Math.max(0, Math.min(63, row));
  }

  const goal = { x: col, y: row };
  const path = planPath(goal, { stopShort, beside, spots, noWorld });
  pathQueue = path;
  pathGoal = path.length ? goal : null;
  pathGoalOpts = { stopShort, beside, spots, noWorld };
  pathCrossDelta = cross;
  pathBeyond = cross ? beyond : null;
  pathArrive = onArrive;
  pathUntil = until;
  if (!cross && path.length === 0 && onArrive) {
    // Already standing at (or beside) the goal: arrive right away
    const pos = currentPosition();
    const adjacent = pos && (spots
      ? spots.some((t) => t.x === Math.round(pos.x) && t.y === Math.round(pos.y)) // already standing on one of them
      : Math.max(Math.abs(Math.round(pos.x) - col), Math.abs(Math.round(pos.y) - row)) <= 1);
    if (adjacent) { fireArrive(); return -1; }
    pathArrive = null;
    pathUntil = null;
    return 0;
  }
  if (cross && path.length === 0) {
    // Already on the edge tile: cross right away
    if (!moveInFlight) {
      moveInFlight = true;
      afterCross = pathBeyond ? { goal: pathBeyond } : null; pathBeyond = null;
      processMovement(movementContext, cross)
        .catch((err) => console.error('Error crossing the edge:', err))
        .finally(() => { moveInFlight = false; });
    }
    return -1;
  }
  if (path.length && !loopTimer) loopTick();
  return path.length + (cross ? 1 : 0);
}

/** Next queued step as a unit delta from where the player actually is, or null to abandon. */
function nextPathDelta() {
  const pos = currentPosition();
  const next = pathQueue[0];
  if (!pos || !next) return null;
  const dx = next.x - Math.round(pos.x);
  const dy = next.y - Math.round(pos.y);
  if (dx === 0 && dy === 0) { pathQueue.shift(); return nextPathDelta(); }
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return null; // desynced (teleport, grid change)
  return { dx, dy };
}

function loopTick() {
  loopTimer = null;
  const keyboard = hasDirectionPressed();
  if (keyboard && pathQueue.length) clearPath(); // keys win over a queued walk
  if (!keyboard && pathQueue.length === 0) {
    // Movement stopped: let React catch up with the final position right away
    pathGoal = null;
    keyStepsThisPress = 0;
    playersInGridManager.flushReactSync();
    return;
  }
  const now = Date.now();
  // The second step of a key press waits for the hold delay; everything else runs at step cadence
  const interval = keyboard && keyStepsThisPress === 1 ? HOLD_REPEAT_DELAY_MS : MOVEMENT_STEP_MS;
  const due = interval - (now - lastMovementTime);
  if (!moveInFlight && movementContext && due <= 0) {
    let forced = null;
    if (!keyboard) {
      forced = nextPathDelta();
      if (!forced) { clearPath(); loopTimer = setTimeout(loopTick, LOOP_POLL_MS); return; }
    }
    if (forced && offGrid(pathQueue[0])) {
      // The route's next step leaves this grid: a seamless crossing. It waits, where it stands, while the
      // last crossing is still being confirmed or the next grid's bundle is being fetched again (a route
      // that dips into a grid and back out); the rest of the route is held for continueAfterCrossing.
      const step = pathQueue[0];
      if (locationChangeManager.isInProgress() || !seamlessNeighbour(movementContext.currentPlayer, step.x, step.y)) {
        if (!crossWaitSince) crossWaitSince = now;
        if (now - crossWaitSince > CROSS_WAIT_MS) clearPath(); // it never came: the walk ends here
        loopTimer = setTimeout(loopTick, CROSS_POLL_MS);
        return;
      }
      afterCross = { steps: pathQueue.slice(1), goal: pathGoal, ...crossingOf(step), at: now };
      clearPath();
      lastMovementTime = now;
      moveInFlight = true;
      processMovement(movementContext, forced)
        .catch((err) => console.error('Error crossing the edge:', err))
        .finally(() => { moveInFlight = false; });
      return; // no next tick: continueAfterCrossing starts the loop again in the next grid
    }
    lastMovementTime = now;
    moveInFlight = true;
    if (keyboard) keyStepsThisPress += 1;
    const stepTarget = forced ? pathQueue[0] : null;
    processMovement(movementContext, forced)
      .then((moved) => {
        if (!forced) return;
        if (moved) {
          if (pathQueue[0] === stepTarget) pathQueue.shift();
          if (pathUntil && pathQueue.length && !pathCrossDelta && pathUntil()) pathQueue = []; // near enough already: arrive here
          if (pathQueue.length === 0 && pathCrossDelta) {
            // The walk reached the edge tile: one more step crosses it (transit rules apply)
            const cross = pathCrossDelta;
            pathCrossDelta = null;
            pathQueue = [];
            afterCross = pathBeyond ? { goal: pathBeyond } : null; pathBeyond = null; // the walk carries on in the next grid, if the crossing is seamless
            moveInFlight = true;
            processMovement(movementContext, cross)
              .catch((err) => console.error('Error crossing the edge:', err))
              .finally(() => { moveInFlight = false; });
          } else if (pathQueue.length === 0) {
            fireArrive();
          }
          return;
        }
        // Blocked mid-walk: re-plan once from here, then give up
        if (pathGoal && !pathReplanned) {
          pathReplanned = true;
          pathQueue = planPath(pathGoal, pathGoalOpts);
          if (!pathQueue.length) clearPath();
        } else {
          clearPath();
        }
      })
      .catch((err) => { console.error('Error processing movement:', err); clearPath(); })
      .finally(() => { moveInFlight = false; });
    loopTimer = setTimeout(loopTick, keyboard && keyStepsThisPress === 1 ? HOLD_REPEAT_DELAY_MS : MOVEMENT_STEP_MS);
    return;
  }
  loopTimer = setTimeout(loopTick, Math.max(LOOP_POLL_MS, due));
}

// Clear all pressed keys when window loses focus or visibility
if (typeof window !== 'undefined') {
  window.addEventListener('blur', stopMovement);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMovement(); });

  // Debug helpers (accessible from console)
  window.debugMovementKeys = () => Array.from(pressedKeys);
  window.resetMovementKeys = stopMovement;
}

// Helper function to handle key press events
export function handleKeyDown(event, currentPlayer, TILE_SIZE, masterResources,
  setCurrentPlayer,
  setGridId,
  setGrid,
  setTileTypes,
  setResources,
  updateStatus,
  closeAllPanels,
  localPlayerMoveTimestampRef,
  bulkOperationContext,
  strings = null,
  transitionFadeControl = null)
{
  // Ignore modifier keys
  if (MODIFIER_KEYS.includes(event.key)) {
    return;
  }

  // Use event.code for numpad keys (consistent regardless of NumLock state)
  // Use event.key for all other keys (handles WASD, arrows, etc.)
  const isNumpadKey = event.code && event.code.startsWith('Numpad');
  const keyToTrack = isNumpadKey ? event.code : event.key;

  // Prevent default browser scrolling for numpad navigation keys (when NumLock is off)
  if (isNumpadKey) {
    event.preventDefault();
  }

  // Latest arguments from App.js (also refreshed by setMovementContext on every App state change)
  setMovementContext({
    ...(movementContext || {}), // keep keys only App sets (onEnterTile)
    currentPlayer, TILE_SIZE, masterResources,
    setCurrentPlayer, setGridId, setGrid, setTileTypes, setResources,
    updateStatus, closeAllPanels, localPlayerMoveTimestampRef, bulkOperationContext,
    strings, transitionFadeControl
  });

  // OS auto-repeat: the loop already handles held keys
  if (event.repeat) return;

  pressedKeys.add(keyToTrack);
  if (!DIRECTIONS[keyToTrack]) return;
  afterCross = null; // keys win over a walk waiting to carry on across a border

  // First step right now (if the cooldown allows), then the loop takes over
  if (!loopTimer) loopTick();
}

// Helper function to handle key release events
export function handleKeyUp(event) {
  const isNumpadKey = event.code && event.code.startsWith('Numpad');
  const keyToRemove = isNumpadKey ? event.code : event.key;
  pressedKeys.delete(keyToRemove);

  // Also clear all keys if a modifier is released (failsafe)
  if (MODIFIER_KEYS.includes(event.key)) {
    pressedKeys.clear();
  }
}

// Process movement based on all currently pressed keys
async function processMovement({ currentPlayer, TILE_SIZE, masterResources,
  setCurrentPlayer,
  setGridId,
  setGrid,
  setTileTypes,
  setResources,
  updateStatus,
  closeAllPanels,
  localPlayerMoveTimestampRef,
  bulkOperationContext,
  strings = null,
  transitionFadeControl = null,
  onEnterTile = null }, forcedDelta = null)
{
  const directions = DIRECTIONS;

  // Movement vector: a queued walk step, or the sum of all pressed keys
  let totalDx = 0;
  let totalDy = 0;

  if (forcedDelta) {
    totalDx = forcedDelta.dx;
    totalDy = forcedDelta.dy;
  } else {
    for (const key of pressedKeys) {
      const movement = directions[key];
      if (movement) {
        totalDx += movement.dx;
        totalDy += movement.dy;
      }
    }
  }

  // If no movement, return
  if (totalDx === 0 && totalDy === 0) return false;

  // Clamp diagonal movement to -1, 0, or 1
  totalDx = Math.max(-1, Math.min(1, totalDx));
  totalDy = Math.max(-1, Math.min(1, totalDy));
  if (totalDx) setPlayerFacing(totalDx); // the figure turns the way it walks (a blocked step turns it too)
  playerSideways = totalDx !== 0;

  if (currentPlayer.iscamping) {
    FloatingTextManager.addFloatingText(32, currentPlayer.location.x, currentPlayer.location.y, TILE_SIZE);
    stopMovement();
    return false;
  }

  const playerId = currentPlayer._id.toString();
  const gridId = currentPlayer.location.g;
  const playersInGrid = playersInGridManager.getPlayersInGrid(gridId);
  if (!playersInGrid || !playersInGrid[playerId]) {
    // Mid grid-change (the record lives on another grid now): stop until the next key press
    stopMovement();
    return false;
  }

  const currentPosition = playersInGrid[playerId].position;
  const targetX = Math.round(currentPosition.x + totalDx);
  const targetY = Math.round(currentPosition.y + totalDy);

  // Normal movement validation for all players (boats use existing transit logic)
  if (!Array.isArray(masterResources)) {
    console.error('masterResources is not an array:', masterResources);
    return false;
  }
  // Edge crossings (isValidMove triggers them) must not keep stepping while the grid changes. A SEAMLESS
  // one is the exception (the next grid is drawn beside this one, World/WorldRing): the step simply lands
  // there, so a held key keeps stepping and a tap's walk carries on (owner 2026-12-02)
  if (targetX < 0 || targetY < 0 || targetX > 63 || targetY > 63) {
    if (!seamlessNeighbour(currentPlayer, targetX, targetY)) stopMovement();
  }

  // Walking into a signpost takes it (BL-7): the avatar steps ONTO the signpost, then the same
  // path as a tap on it runs (App's onEnterTile -> handleTileClick). Signposts stay impassable in
  // resources.json, so A*, NPCs and placement still route around them; only this deliberate
  // step may enter one.
  const signpost = onEnterTile && GlobalGridStateTilesAndResources.getResources()?.find(
    (r) => r && r.x === targetX && r.y === targetY && typeof r.type === 'string' && r.type.startsWith('Signpost')
  );
  if (signpost) stopMovement();

  if (!signpost && !(await isValidMove(targetX, targetY, masterResources,
    currentPlayer,
    setCurrentPlayer,
    setGridId,
    setGrid,
    setTileTypes,
    setResources,
    updateStatus,
    TILE_SIZE,
    closeAllPanels,
    bulkOperationContext,
    strings,
    transitionFadeControl
  ))) {
    return false;
  }

  const finalPosition = { x: targetX, y: targetY };
  const timestamp = Date.now();

  // Update the local player movement timestamp to prevent our own broadcasts from overriding
  if (localPlayerMoveTimestampRef) {
    localPlayerMoveTimestampRef.current = timestamp;
  }

  playersInGridManager.updatePC(gridId, playerId, {
    position: finalPosition,
    lastUpdated: timestamp,
  });

  // Ground that hurts (lava) burns on a clock, walking or standing: each step advances it, so a
  // run across lava is charged for the time it takes
  burnTick(gridId, playerId, TILE_SIZE);

  maybePrefetchAcrossEdge(currentPlayer, playerId, finalPosition);
  // The camera follows the animated position from PixiRendererPCs (PixiCamera.follow).

  // Walking onto a doober collects it exactly as a click on that tile would
  // (App.js routes onEnterTile through handleTileClick, so inventory, VFX, feedback,
  // quests and the server call are the same code path). "special" collectables (the
  // cave Gem) take the same path as doobers in handleTileClick, so they count too.
  // A farm animal that is ready to collect ("processing") counts too: App's onEnterTile
  // harvests it the way a tap on it would.
  if (onEnterTile) {
    const here = GlobalGridStateTilesAndResources.getResources()?.find(
      (r) => r && (r.category === 'doober' || (r.category === 'special' && r.action === 'collect')) && r.x === targetX && r.y === targetY
    );
    const readyAnimal = !here && currentPlayer?.location?.g && Object.values(NPCsInGridManager.getNPCsInGrid(currentPlayer.location.g) || {}).some(
      (n) => n && n.action === 'graze' && n.state === 'processing' && Math.floor(n.position?.x) === targetX && Math.floor(n.position?.y) === targetY
    );
    if (here || readyAnimal) onEnterTile(targetY, targetX, here || null);
  }
  // Let the step onto the signpost play before the trip starts
  if (signpost) setTimeout(() => onEnterTile(targetY, targetX, signpost), MOVEMENT_STEP_MS);
  return true;
}

// Prefetch the neighbour's bundle when the player is this close to an edge
// (docs/phase-3-contract.md §4.3). GridPrefetch dedupes: a cached, in-flight
// or refused coord is a no-op, so repeated steps along an edge do not refetch.
const EDGE_PREFETCH_TILES = 2;

function maybePrefetchAcrossEdge(currentPlayer, playerId, position) {
  const gridCoord = currentPlayer.location?.gridCoord ?? GlobalGridStateTilesAndResources.getGridMeta()?.gridCoord;
  if (gridCoord == null) return; // dungeons / FTUE cave: no neighbours
  // Edge travel needs a Horse; do not create grid copies for players who cannot cross yet
  if (!currentPlayer.skills?.some((item) => item.type === 'Horse' && item.quantity > 0)) return;

  const directions = [];
  if (position.x <= EDGE_PREFETCH_TILES) directions.push('W');
  if (position.x >= 63 - EDGE_PREFETCH_TILES) directions.push('E');
  if (position.y <= EDGE_PREFETCH_TILES) directions.push('N');
  if (position.y >= 63 - EDGE_PREFETCH_TILES) directions.push('S');

  for (const direction of directions) {
    const travel = canTravel(gridCoord, direction);
    if (travel.ok && !travel.snapshot) prefetchNeighbour(playerId, travel.gridCoord); // someone else's homestead is not prefetched (grid-prefetch refuses it)
  }
}

async function isValidMove(targetX, targetY, masterResources,
  currentPlayer,
  setCurrentPlayer,
  setGridId,
  setGrid,
  setTileTypes,
  setResources,
  updateStatus,
  TILE_SIZE,
  closeAllPanels,
  bulkOperationContext,
  strings = null,
  transitionFadeControl = null
 ) {  // Function to check if movement is valid
  const tiles = GlobalGridStateTilesAndResources.getTiles();
  const resources = GlobalGridStateTilesAndResources.getResources();
  

  if (!Array.isArray(resources)) {
    console.warn('⛔ Movement blocked: resources is not an array yet.', resources);
    return false;
  }

  // 1️⃣ **Check if the target is out of bounds**
  if (targetX < 0 || targetY < 0 || targetX > 63 || targetY > 63) {
//  console.warn(`⛔ Movement blocked: (${targetX}, ${targetY}) is out of bounds.`);
    const direction =
      targetX < 0 ? "Signpost W" :
      targetX > 63 ? "Signpost E" :
      targetY < 0 ? "Signpost N" :
      targetY > 63 ? "Signpost S" :
      null;
    if (!direction) { console.warn(`⛔ Invalid movement direction from (${targetX}, ${targetY}).`); return false; }

    // §4.1: validate the crossing BEFORE any fade or request. A refusal shows
    // the status and the player simply stays on the tile.
    const gridCoord = currentPlayer.location?.gridCoord ?? GlobalGridStateTilesAndResources.getGridMeta()?.gridCoord;
    if (gridCoord == null) {
      if (updateStatus) updateStatus(105);
      return false;
    }
    const travel = canTravel(gridCoord, direction.replace('Signpost ', ''));
    if (!travel.ok) {
      if (updateStatus) updateStatus(travel.reason);
      return false;
    }

    // Continuous world (World/WorldRing; Settings > "Render large world"): the next grid is drawn beside this one,
    // so the step lands on the tile it points at there, if that tile can be walked on, and nothing fades
    let seamlessArrival = null;
    const seamless = seamlessNeighbour(currentPlayer, targetX, targetY);
    if (seamless) {
      const { next } = seamless;
      if (locationChangeManager.isInProgress()) return false; // the last crossing is still being confirmed: the step waits, silently
      const clamp = (v) => Math.max(0, Math.min(63, v));
      const ax = targetX < 0 ? 63 : targetX > 63 ? 0 : clamp(targetX);
      const ay = targetX < 0 || targetX > 63 ? clamp(targetY) : (targetY < 0 ? 63 : 0);
      // (asked of the NEXT grid's NPCs, where they stood: the live grid's were asked, in that grid's numbers,
      // so a cow standing at the mirror tile in this grid closed the border)
      const open = await isTileValidForPlayer(ax, ay, next.tiles, next.resources, masterResources, currentPlayer, updateStatus, strings, TILE_SIZE, ringNpcs(next.npcs, masterResources));
      if (!open) return false;
      seamlessArrival = { x: ax, y: ay };
    }

    // No fade here: changePlayerLocation starts it (or skips it when the
    // neighbour's bundle is prefetched).
    const skills = currentPlayer.skills;

    handleTransitSignpost(
      currentPlayer,
      direction,
      setCurrentPlayer,
      setGridId,
      setGrid,
      setTileTypes,
      setResources,
      updateStatus,
      TILE_SIZE,
      skills,
      closeAllPanels,
      bulkOperationContext,
      null, // masterResources not available
      strings,
      null,  // masterTrophies not available in PlayerMovement
      transitionFadeControl,
      { edgeWalk: true, seamlessArrival }
    );
    return false; // Prevent normal movement handling
  };

  // 2️⃣ **Check if tile is valid for movement (using existing isValidTile function)**
  const canMove = await isTileValidForPlayer(targetX, targetY, tiles, resources, masterResources, currentPlayer, updateStatus, strings, TILE_SIZE);
  if (!canMove) {
  }
  return canMove;
}


/**
 * Put the camera on the player immediately (grid arrival, panel "go to" buttons).
 * The camera itself lives in Render/PixiRenderer/PixiCamera.js; the extra arguments are
 * accepted for the existing call sites and ignored.
 */
export function centerCameraOnPlayer(position, TILE_SIZE, zoomScale, retryCount, gridPosition, settlementPosition, instant = false) {
  if (!position || typeof position.x !== 'number' || typeof position.y !== 'number') {
    console.warn('⚠️ [CAMERA] Cannot center camera - invalid position:', position);
    return Promise.resolve(false);
  }
  if (instant) {
    // Grid arrival: snap, no look-around pan
    PixiCamera.resetPan();
    PixiCamera.follow(position.x, position.y);
    return Promise.resolve(true);
  }
  // Panel buttons (a conversation is about to play at the avatar): make sure the avatar is
  // visible in the part of the board no panel covers, easing the camera there if needed.
  revealPlayerBesidePanels();
  return Promise.resolve(true);
}

/**
 * The part of the board nothing covers, as a region in host px: the board minus a panel or
 * the chat docked over its left side (phones), the floating nav pill (bottom in portrait,
 * left in landscape) and a notification dropped over its top. On desktop panels sit beside
 * the board, so the region is the whole board. A cover taller than wide trims the side it
 * sits on; any other cover trims the top or bottom half it sits in.
 */
export function visibleBoardRegion() {
  const host = document.querySelector('.pixi-container');
  if (!host) return null;
  const h = host.getBoundingClientRect();
  const region = { left: 0, top: 0, right: h.width, bottom: h.height };
  const covers = document.querySelectorAll('.panel-container, .chat-panel-slideout, .nav-column, #notification-container > *');
  covers.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const overlapX = Math.min(r.right, h.right) - Math.max(r.left, h.left);
    const overlapY = Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top);
    if (overlapX <= 0 || overlapY <= 0) return; // beside the board (desktop)
    if (r.height > r.width) {
      if (r.left + r.width / 2 < h.left + h.width / 2) region.left = Math.max(region.left, r.right - h.left);
      else region.right = Math.min(region.right, r.left - h.left);
    } else if (r.top + r.height / 2 < h.top + h.height / 2) region.top = Math.max(region.top, r.bottom - h.top);
    else region.bottom = Math.min(region.bottom, r.top - h.top);
  });
  // no room left: use the whole board
  if (region.right - region.left < 80) { region.left = 0; region.right = h.width; }
  if (region.bottom - region.top < 80) { region.top = 0; region.bottom = h.height; }
  return region;
}

/** PixiCamera.revealPlayerIn over visibleBoardRegion(). */
export function revealPlayerBesidePanels() {
  const region = visibleBoardRegion();
  return region ? PixiCamera.revealPlayerIn(region) : false;
}

/** Ease the camera so tile (x, y) of a `size`-tile footprint is in visibleBoardRegion(). */
export function revealTileBesidePanels(x, y, size = 1) {
  const region = visibleBoardRegion();
  if (!region) return false;
  const tile = PixiCamera.getTileSize();
  const centerOffset = (size - 1) / 2;
  return PixiCamera.revealPointIn((x + centerOffset + 0.5) * tile, (y - centerOffset + 0.5) * tile, region);
}

// `npcs`: the NPCs to ask about instead of the live grid's (a tile of another grid: the seamless arrival)
export async function isTileValidForPlayer(x, y, tiles, resources, masterResources, currentPlayer = null, updateStatus = null, strings = null, TILE_SIZE = null, npcs = null) {
  x = Math.floor(x);
  y = Math.floor(y);
  // Check if tile is out of bounds
  if (x < 0 || y < 0 || y >= tiles.length || x >= tiles[0].length) {
    console.warn(`⛔ Tile (${x}, ${y}) is out of bounds.`);
    return false;
  }
  // Get the tile type
  const tileType = tiles[y][x];
  // Ensure the tile type exists
  if (!tileType) { console.warn(`⛔ Invalid tile at (${x}, ${y}) - No tileType found.`); return false; }

  // **Special case: If player is in boat, they can only move on water tiles**
  if (currentPlayer?.isinboat) {
    if (tileType === 'w') {
      console.log(`🚤 Boat player can move to water tile (${x}, ${y})`);
      return true;
    } else {
      console.warn(`⛔ Boat player cannot move to non-water tile (${x}, ${y}): ${tileType}`);
      return false;
    }
  }

  // **Step 1: Check if tile itself is passable using masterResources (normal players)**
  const tileResource = masterResources.find(resource => resource.type === tileType);

  if (!tileResource || !tileResource.passable) {
    console.warn(`⛔ Tile (${x}, ${y}) is not passable according to masterResources.`);
    return false;
  }
  // **Step 2: Check for an impassable resource in this tile**
  
  const resourceInTile = resources.find(res => res.x === x && res.y === y);
  
  
  if (resourceInTile) {
    // Check if passable is explicitly false (not just falsy)
    if (resourceInTile.passable === false) {
      // Check if it's a door
      if (resourceInTile.action === 'door') {
        // Import the canPassThroughDoor function dynamically
        const { canPassThroughDoor } = await import('./GameFeatures/Doors/Doors');
        if (canPassThroughDoor(resourceInTile, currentPlayer, updateStatus, strings, TILE_SIZE)) {
          console.log(`✅ Player has access - allowing passage through door at (${x}, ${y})`);
          return true;
        }
        // If canPassThroughDoor returned false, it already showed the message
        return false;
      }

      console.warn(`⛔ Tile (${x}, ${y}) contains an impassable resource (${resourceInTile.type}).`);
      return false;
    }
  }

  // **Step 3: Check if there's an impassable NPC in this tile**
  if (npcs || currentPlayer?.location?.g) {
    const npcsInGrid = npcs || NPCsInGridManager.getNPCsInGrid(currentPlayer.location.g);
    if (npcsInGrid) {
      // any tile of an NPC's body blocks (a 2 x 2 Phoenix blocks four: Utils/npcFootprint.js); spawners are passable (BL-19)
      const npcInTile = npcOnTile(npcsInGrid, x, y);
      if (npcInTile && npcInTile.passable === false) {
        console.warn(`⛔ Tile (${x}, ${y}) contains an impassable NPC (${npcInTile.type}).`);
        return false;
      }
    }
  }

  // ✅ If all checks pass, movement is allowed
  return true;
}

// Export renderPositions at the end to avoid initialization issues
export { renderPositions };