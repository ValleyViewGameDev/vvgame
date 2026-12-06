import API_BASE from '../config';
import axios from 'axios';
import { flushSync } from 'react-dom';
import { initializeGridFromData } from '../AppInit';
import NPCsInGridManager from '../GridState/GridStateNPCs';
import playersInGridManager from '../GridState/PlayersInGrid';
import GlobalGridStateTilesAndResources from '../GridState/GlobalGridStateTilesAndResources';
import { mergeTiles } from './ResourceHelpers';
import { centerCameraOnPlayer, continueAfterCrossing } from '../PlayerMovement';
import { hopOffSignpost } from './arrivalHop';
import { earnTrophy } from '../GameFeatures/Trophies/TrophyUtils';
import { showNotification } from '../UI/Notifications/Notifications';
import locationChangeManager from './LocationChangeManager';
import { takePrefetched, clear as clearPrefetch } from './GridPrefetch';
import { isGridVisited, markGridVisited, toServerFormat, parseGridCoord } from './gridsVisitedUtils';
import farmState from '../FarmState';
import ambientVFXManager from '../VFX/AmbientVFXManager';
import soundManager from '../Sound/SoundManager';
import { loadMasterResources, loadMasterTrophies, loadGlobalTuning } from './TuningManager';
import { isViewOnly, enterViewOnly, leaveViewOnly, isOthersHomestead } from './viewOnly';
import { prepareAtlasForGrid, gridTypes } from '../Render/PixiRenderer/AtlasTextures';
import WorldRing from '../World/WorldRing';
import { isSeamlessWorldOn } from '../World/seamlessWorld';
import { hold as holdRender, release as releaseRender } from '../Render/PixiRenderer/renderHold';
import { animateAcrossGrids, getVisualPosition } from '../Render/RenderAnimatePosition';
import { canHandOver, takeLive, giveLive, hideLiveActors, addFieldShift } from '../Render/PixiRenderer/liveDisplay';
import PixiCamera from '../Render/PixiRenderer/PixiCamera';

export const updateGridResource = async (
  gridId,
  resource,
  broadcast = true
) => {
  //console.log('UPDATE GRID RESOURCE; resource = ', resource);

  try {
    const { x, y, growEnd, craftEnd, craftedItem, type, stationLevel, slots } = resource;

    // A removal (type null) goes through the validated route (game-server routes/actionRoutes.js
    // /action/remove: the player's own grid only). Every gameplay write that places or changes a
    // resource has its own /action/* route; only the debug panel still writes through update-grid.
    if (type === null || type === undefined) {
      let playerId = null;
      try { playerId = JSON.parse(localStorage.getItem('player') || 'null')?.playerId || null; } catch (_) { /* storage off */ }
      const removed = await axios.post(`${API_BASE}/api/action/remove`, { playerId, gridId, x, y });
      return { success: !!removed.data?.success };
    }

    // ✅ 1. Flat payload — no "newResource" key
    const payload = {
      resource: {
        type,
        x,
        y,
        ...(growEnd !== undefined && { growEnd }),
        ...(craftEnd !== undefined && { craftEnd }),
        ...(craftedItem !== undefined && { craftedItem }),
        ...(stationLevel !== undefined && { stationLevel }),
        ...(slots !== undefined && { slots }),
      },
      broadcast, // optional - depending on your server usage
    };
    //console.log('UPDATE GRID RESOURCE; payload = ', payload);

    // ✅ 2. Update the database
    const response = await axios.patch(`${API_BASE}/api/update-grid/${gridId}`, payload);
    if (!response.data.success) throw new Error('Failed DB update');

    return { success: true };
  } catch (error) {
    console.error('❌ Error in updateGridResource:', error);
    return { success: false };
  }
};


export const convertTileType = async (gridId, x, y, newType, setTileTypes = null) => {
  try {
    //console.log(`Converting tile at (${x}, ${y}) to type: ${newType}`);

    // Update the tile in the database
    const response = await axios.patch(`${API_BASE}/api/update-tile/${gridId}`, {
      x,
      y,
      newType,
    });

    if (response.data.success) {
      //console.log(`✅ Tile at (${x}, ${y}) successfully updated to ${newType} in the database.`);

      // ✅ Immediately update local state optimistically
      if (setTileTypes) {
        setTileTypes((prevTiles) => {
          const updated = mergeTiles(prevTiles, [{ x, y, type: newType }]);
          console.log("🌱 Optimistically updated tileTypes (emitter):", updated);
          return updated;
        });
      }
    } else {
      console.error(`❌ Failed to update tile at (${x}, ${y}):`, response.data.message);
    }
  } catch (error) {
    console.error(`❌ Error converting tile at (${x}, ${y}):`, error);
  }
};

/**
 * Arrival offsets: where the player stands relative to a signpost when
 * arriving next to it. This is the ONE copy of the table; Transit passes the
 * signpost name, changePlayerLocation applies the offset.
 */
export const SIGNPOST_ARRIVAL_OFFSETS = {
  'Signpost NE':   { x: -1, y: 1 },
  'Signpost E':    { x: -1, y: 0 },
  'Signpost SE':   { x: -1, y: -1 },
  'Signpost S':    { x: 0,  y: -1 },
  'Signpost SW':   { x: 1,  y: -1 },
  'Signpost W':    { x: 1,  y: 0 },
  'Signpost NW':   { x: 1,  y: 1 },
  'Signpost N':    { x: 0,  y: 1 },
  'Signpost Home': { x: -1, y: 0 }, // arriving in town: one tile left of Signpost Home
  'Signpost Town': { x: 1,  y: 0 }, // arriving at the homestead: one tile right of Signpost Town
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Resolve the arrival tile. Precedence:
 *   1. `spawn` from the server (dungeon entry/exit, FTUE exit, home fallback)
 *   2. `arrival.findSignpost` located in the loaded resources, plus
 *      `arrival.offset` (or the SIGNPOST_ARRIVAL_OFFSETS entry for that signpost)
 *   3. `arrival.fallback`
 *   4. `arrival.x/y`, then `target.x/y`
 *   5. {0,0}
 */
export function resolveArrivalPosition(arrival = {}, target = {}, spawn = null, resources = []) {
  if (spawn && isNum(spawn.x) && isNum(spawn.y)) {
    // The server's spawn wins (going home it is the open tile beside Signpost Town). After a
    // signpost use the player still lands ON the signpost and hops off onto the spawn tile.
    const signpost = arrival.findSignpost && !arrival.noHop
      ? (resources || []).find((res) => res.type === arrival.findSignpost)
      : null;
    return {
      x: spawn.x, y: spawn.y, source: 'spawn',
      ...(signpost && isNum(signpost.x) && isNum(signpost.y) ? { signpost: { x: signpost.x, y: signpost.y } } : {}),
    };
  }

  if (arrival.findSignpost) {
    const signpost = (resources || []).find((res) => res.type === arrival.findSignpost);
    if (signpost && isNum(signpost.x) && isNum(signpost.y)) {
      const offset = arrival.offset || SIGNPOST_ARRIVAL_OFFSETS[arrival.findSignpost] || { x: 0, y: 0 };
      return {
        x: signpost.x + offset.x, y: signpost.y + offset.y, source: 'signpost',
        // a signpost use hops off the signpost on arrival (Utils/arrivalHop.js); an edge-walk does not
        ...(arrival.noHop ? {} : { signpost: { x: signpost.x, y: signpost.y } }),
      };
    }
    console.log(`⚠️ [ARRIVAL] ${arrival.findSignpost} not found in destination grid`);
  }

  if (arrival.fallback && isNum(arrival.fallback.x) && isNum(arrival.fallback.y)) {
    return { x: arrival.fallback.x, y: arrival.fallback.y, source: 'fallback' };
  }
  if (isNum(arrival.x) && isNum(arrival.y)) {
    return { x: arrival.x, y: arrival.y, source: 'arrival' };
  }
  if (isNum(target.x) && isNum(target.y)) {
    return { x: target.x, y: target.y, source: 'target' };
  }
  return { x: 0, y: 0, source: 'default' };
}

/**
 * The one HTTP call that resolves and loads a grid for the player.
 * Returns `response.data` = `{ grid, location, spawn, ownerUsername }`
 * (see docs/phase-2-contract.md). Throws the axios error on failure.
 *
 * `leave` (docs/phase-3-contract.md §4.2) carries the from-grid's queued NPC
 * positions and the player's last x/y/hp/maxhp so a crossing is one round trip:
 *   { fromGridId, npcPositions: { [npcId]: {x,y} }, state: { x, y, hp, maxhp } }
 */
export async function enterGrid(playerId, target, leave = undefined, frontierId = undefined) {
  const body = { playerId, target };
  if (leave) body.leave = leave;
  if (frontierId) body.frontierId = String(frontierId); // lets the server read Player and Frontier in one round trip
  const response = await axios.post(`${API_BASE}/api/enter-grid`, body);
  return response.data;
}

/**
 * Seed every client store from an `enter-grid` grid payload: grid meta,
 * tiles + resources (+ FarmState, ambient VFX, music), NPCs, and the local PC
 * record. Used by changePlayerLocation and by App boot (`{type:'current'}`).
 *
 * @param {object} grid       `response.data.grid`
 * @param {object} player     the player AFTER the location merge
 * @param {object} opts       { setGrid, setResources, setTileTypes, TILE_SIZE?, pixiBaseTileSize?, masterResources?, ownerUsername? }
 */
export async function seedGridFromBundle(grid, player, opts = {}) {
  const playerId = String(player._id || player.playerId);
  // someone else's homestead (a developer's visit) is shown read-only, on every load path:
  // a crossing, a refresh, a zoom back in (Utils/viewOnly.js)
  if (isOthersHomestead(grid, player)) enterViewOnly(String(grid._id), opts.ownerUsername ?? grid.ownerUsername ?? null);
  else leaveViewOnly();
  const masterResources = opts.masterResources || await loadMasterResources();
  const tuning = await loadGlobalTuning();
  const pixiBaseTileSize = opts.pixiBaseTileSize || tuning?.closeZoom || null;
  const TILE_SIZE = opts.TILE_SIZE || playersInGridManager.tileSize || pixiBaseTileSize || 40;

  GlobalGridStateTilesAndResources.setGridMeta({
    gridId: String(grid._id),
    gridType: grid.gridType ?? null,
    gridCoord: grid.gridCoord ?? null,
    templateKey: grid.templateKey ?? null,
    ownerId: grid.ownerId ? String(grid.ownerId?._id ?? grid.ownerId) : null,
    ownerUsername: opts.ownerUsername ?? null,
    isFTUECave: !!grid.isFTUECave,
    region: grid.region ?? null,
    settlementId: grid.settlementId ? String(grid.settlementId) : null,
    frontierId: grid.frontierId ? String(grid.frontierId) : null,
  });

  await initializeGridFromData(
    TILE_SIZE,
    grid,
    opts.setGrid,
    opts.setResources,
    opts.setTileTypes,
    player,
    masterResources,
    pixiBaseTileSize
  );

  // Server sends NPCsInGrid as a bare map with NPCsInGridLastUpdated beside it
  const npcData = grid.NPCsInGrid && typeof grid.NPCsInGrid === 'object' && 'npcs' in grid.NPCsInGrid
    ? grid.NPCsInGrid
    : { npcs: grid.NPCsInGrid || {}, lastUpdated: grid.NPCsInGridLastUpdated || 0 };
  // The atlas pages this grid draws from (buildings, trees, NPC figures: AtlasTextures.js, BL-24),
  // loaded before the grid is shown so nothing pops in after the fade; pages it does not use are released
  const ownHomestead = grid.gridType === 'homestead' && String(grid.ownerId?._id ?? grid.ownerId ?? '') === playerId;
  await prepareAtlasForGrid(gridTypes(GlobalGridStateTilesAndResources.getResources(), npcData.npcs), masterResources, { homestead: ownHomestead });
  await NPCsInGridManager.initializeFromData(String(grid._id), npcData);
  // The PC record comes from the Player (location.x/y, hp, maxhp, base stats + powers), not the bundle
  await playersInGridManager.initializeForPlayer(String(grid._id), { ...player, _id: playerId });
}

/**
 * Map an `enter-grid` failure to a status message. Returns a string or a
 * string id for updateStatus.
 */
function enterGridErrorStatus(error, strings) {
  const status = error?.response?.status;
  const reason = error?.response?.data?.reason || error?.response?.data?.error;
  if (status === 403 && reason === 'not-your-homestead') {
    return strings?.[10020] || 'That homestead belongs to someone else.';
  }
  if (status === 404) {
    if (reason === 'no-homestead') return 113; // "Your homestead is being prepared..."
    if (reason === 'no-dungeon-here') return 105; // no dungeon registered for the grid we left: a travel problem, not a closed dungeon
    if (reason === 'no-cell') return 10021; // an empty or reserved cell (a developer's snapshot try lands here): "You can't go that way."
    return 105; // "There was a problem trying to travel."
  }
  if (status === 503) {
    return strings?.[10012] || 'Down for maintenance';
  }
  if (status === 400) return 105;
  return 105;
}

/** Let PixiJS render a few frames (e.g. at a new camera position) before continuing. */
const waitForFrames = (count = 3) => new Promise((resolve) => {
  let frameCount = 0;
  const tick = () => {
    frameCount++;
    if (frameCount >= count) resolve();
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

/**
 * The one grid-change executor. Every way a player changes grid ends here.
 *
 * Two paths (docs/phase-3-contract.md §4):
 *   fade    : fade → ONE awaited `enter-grid` (with `leave`) → seed → arrive → fade up
 *   no-fade : a prefetched bundle for `target.gridCoord` (GridPrefetch) is
 *             seeded immediately (a short fade is still shown for now, see startFade); `enter-grid` (with `leave`, and
 *             the arrival x/y on the target) is sent WITHOUT awaiting it. If the
 *             server refuses (403/404/5xx) the client reverts to the previous
 *             grid/tile through the fade path and shows 105 (10020 on 403).
 * The LocationChangeManager lock is held from the first store write until the
 * crossing is committed (fade path: the response; no-fade path: when the
 * deferred request settles) and released on every exit.
 *
 * @param {object}   currentPlayer
 * @param {object}   target   a docs/phase-2-contract.md target:
 *                            {type:'coord', gridCoord} | {type:'home'} | {type:'town'} |
 *                            the two dungeon targets ({fromGridId} on entry) | {type:'current'}
 *                            Optional target.x / target.y when the arrival tile is already known.
 * @param {Function} setCurrentPlayer
 * @param {Function} setGridId
 * @param {Function} setGrid
 * @param {Function} setTileTypes
 * @param {Function} setResources
 * @param {Function} updateStatus
 * @param {Function} closeAllPanels
 * @param {object}   bulkOperationContext
 * @param {object}   strings
 * @param {object}   transitionFadeControl   { startTransition, endTransition }
 * @param {object}   arrival  { findSignpost?: 'Signpost W' | 'Signpost Town' | 'Signpost Home' | ...,
 *                              offset?: {x,y}   (overrides the SIGNPOST_ARRIVAL_OFFSETS entry),
 *                              fallback?: {x,y} (used when the signpost is missing),
 *                              x?, y?           (explicit tile, lowest precedence after fallback),
 *                              noPrefetch?: true (always use the fade path; used by the revert) }
 *                            Precedence: server `spawn` > findSignpost > fallback > arrival.x/y > target.x/y.
 * @returns {Promise<boolean>} true when the player is standing in the new grid; false on any
 *                             failure (status already shown, fade ended, lock released).
 */
export const changePlayerLocation = async (
  currentPlayer,
  target,
  setCurrentPlayer,
  setGridId,
  setGrid,
  setTileTypes,
  setResources,
  updateStatus,
  closeAllPanels,
  bulkOperationContext,
  strings,
  transitionFadeControl,
  arrival = {}
) => {
  const startFade = () => (transitionFadeControl?.startTransition ? transitionFadeControl.startTransition() : Promise.resolve());
  const endFade = () => {
    if (transitionFadeControl?.endTransition) transitionFadeControl.endTransition();
  };

  // Synchronous checks first: nothing fades and nothing is touched for a refused change.
  if (!target || !target.type) {
    console.error('❌ changePlayerLocation: invalid target', target);
    return false;
  }

  if (bulkOperationContext?.isAnyBulkOperationActive?.()) {
    if (updateStatus) updateStatus(470); // "Cannot travel right now, farming actions in progress."
    return false;
  }

  const lock = locationChangeManager.tryAcquire(`to ${target.type}${target.gridCoord != null ? ` ${target.gridCoord}` : ''}${arrival.seamless ? ', seamless' : ''}`);
  if (!lock) {
    if (updateStatus) updateStatus('Location change in progress, please wait...');
    return false;
  }
  const phase = (text) => locationChangeManager.setPhase(lock, text); // what a blocked or taken-over change reports

  const playerId = String(currentPlayer._id || currentPlayer.playerId);
  // Someone else's homestead: enter-grid takes a developer there for real and the load shows it
  // read-only (seedGridFromBundle, Utils/viewOnly.js); for anyone else it refuses (10020).
  const fromView = isViewOnly();
  const fromLocation = currentPlayer.location || {};
  const fromGridId = fromLocation.g ? String(fromLocation.g) : null;
  const fromGridCoord = fromLocation.gridCoord ?? GlobalGridStateTilesAndResources.getGridMeta()?.gridCoord ?? null;
  const fromPC = (fromGridId && playersInGridManager.getAllPCs(fromGridId)?.[playerId]) || null;
  const fromPosition = (fromPC?.position && isNum(fromPC.position.x) && isNum(fromPC.position.y))
    ? { x: fromPC.position.x, y: fromPC.position.y }
    : null;

  // §4.3: a cached neighbour bundle makes this a no-fade crossing. Any grid
  // change drops the cache (it is keyed to the grid we are leaving).
  // Continuous world (World/WorldRing; Settings > "Render large world"): the grid walked into is already loaded and
  // drawn beside this one. Its bundle is used like a prefetched one, and NOTHING fades: the board holds
  // its last frame while the grids swap (renderHold.js) and the player's step carries on.
  const ringBundle = (target.type === 'coord' && arrival.seamless && isSeamlessWorldOn()) ? WorldRing.bundleFor(target.gridCoord) : null;
  const seamless = !!ringBundle;
  const prefetched = ringBundle || ((target.type === 'coord' && !arrival.noPrefetch) ? takePrefetched(target.gridCoord) : null);
  clearPrefetch();

  // Fade to black immediately so the UI reacts on the tap.
  // TEMPORARY: the prefetched (no-network) crossing also fades, because an instant cut between
  // grids reads as jarring. Remove this fade once grid-to-grid travel is seamless (continuous
  // world, docs/phase-3-contract.md §3); then only the network path should fade.
  const fadeToBlackDone = seamless ? Promise.resolve() : startFade();

  if (closeAllPanels && !seamless) closeAllPanels(); // walking on through the world leaves the panels as they are (owner 2026-12-02)

  // ---------------------------------------------------------------- leave
  // §4.2: drain the from-grid's NPC position queue and the local PC's
  // x/y/hp/maxhp into `leave`; no leave-side requests of their own.
  // Nothing of a snapshot is saved (its NPCs never ticked, the player never stood there on the
  // server), and a trip INTO one sends no enter-grid: the from-grid's NPC positions stay queued for
  // the batch timer and the player's own state is flushed before the view starts (below)
  if (fromView && fromGridId) NPCsInGridManager.drainPendingPositions(fromGridId);
  const leave = fromGridId && !fromView
    ? {
        fromGridId,
        npcPositions: NPCsInGridManager.drainPendingPositions(fromGridId),
        state: playersInGridManager.takeDirtyState() || undefined,
      }
    : undefined;
  const restoreLeave = () => {
    if (!leave) return;
    NPCsInGridManager.requeuePositions(leave.fromGridId, leave.npcPositions);
    playersInGridManager.markDirty();
  };

  const fail = (statusMsg, error, { fade = true } = {}) => {
    if (error) console.error('❌ Location change error:', error);
    if (updateStatus && statusMsg != null) updateStatus(statusMsg);
    if (fade) endFade();
    locationChangeManager.release(lock);
    return false;
  };

  /**
   * Seed the stores from `grid`, resolve the arrival tile, place the player,
   * commit React/localStorage, and run the trophy / region / camera / status
   * steps. Shared by both paths. Returns { x, y, toGridId, gtype, updatedPlayer }.
   */
  const arrive = async ({ grid, location, spawn, ownerUsername }) => {
    const toGridId = String(grid._id);
    // Someone else's homestead (a developer's visit): read-only. Before seeding, so FarmState and the
    // write guard already know it (seedGridFromBundle decides the same on every load path)
    const viewOnly = isOthersHomestead(grid, currentPlayer);
    if (viewOnly) enterViewOnly(toGridId, ownerUsername); else leaveViewOnly();

    // Player location: contract `location` merged over the old one
    const mergedLocation = { ...fromLocation, ...location, g: toGridId };
    const fromRegion = fromLocation.region || null;
    const toRegion = grid.region ?? location.region ?? null;

    // The live record held the current hp/maxhp (now in leave.state); carry
    // them onto the player so the record rebuilt on arrival does not regress.
    const updatedPlayer = {
      ...currentPlayer,
      location: mergedLocation,
      hp: leave?.state?.hp ?? fromPC?.hp ?? currentPlayer.hp,
      maxhp: leave?.state?.maxhp ?? fromPC?.maxhp ?? currentPlayer.maxhp,
    };

    // Seed tiles/resources/NPCs/PC from the bundle
    const masterResources = await loadMasterResources();
    await seedGridFromBundle(grid, updatedPlayer, {
      setGrid,
      setResources,
      setTileTypes,
      masterResources,
      ownerUsername,
    });

    // ---------------------------------------------------------------- arrival
    const resolved = resolveArrivalPosition(arrival, target, spawn, GlobalGridStateTilesAndResources.getResources());
    // By signpost: the player lands ON the destination's signpost and then steps off it onto the
    // arrival tile (Utils/arrivalHop.js), so the crossing reads as coming out of the signpost
    const hopFrom = resolved.signpost || null;
    const finalX = hopFrom ? hopFrom.x : resolved.x;
    const finalY = hopFrom ? hopFrom.y : resolved.y;
    console.log(`📍 [ARRIVAL] (${finalX}, ${finalY}) via ${resolved.source}`);

    updatedPlayer.location = { ...mergedLocation, x: finalX, y: finalY };

    // Place the PC on the arrival tile (no slide animation from the old grid's tile)
    playersInGridManager.updatePC(toGridId, playerId, { position: { x: finalX, y: finalY } }, { animate: false });

    // Local gridsVisited mirror (the server marks the bit in enter-grid)
    const toGridCoord = location.gridCoord ?? grid.gridCoord ?? null;
    if (isNum(toGridCoord) && toGridCoord >= 0 && !isGridVisited(currentPlayer.gridsVisited, toGridCoord)) {
      updatedPlayer.gridsVisited = toServerFormat(markGridVisited(currentPlayer.gridsVisited, toGridCoord));
    }
    // Local regionsVisited mirror (the server adds it in enter-grid): the Discover quest goal
    if (toRegion && !(currentPlayer.regionsVisited || []).includes(toRegion)) {
      updatedPlayer.regionsVisited = [...(currentPlayer.regionsVisited || []), toRegion];
    }

    // Commit React + localStorage state (someone else's homestead too: the server has the player there)
    setGridId(toGridId);
    setCurrentPlayer(updatedPlayer);
    localStorage.setItem('player', JSON.stringify(updatedPlayer));
    localStorage.setItem('gridId', toGridId);

    // ---------------------------------------------------------------- side effects
    // First time visiting a valley: trophy + notification
    const gtype = location.gtype || grid.gridType || '';
    if (gtype.startsWith('valley') && strings) {
      const hasValleyTrophy = currentPlayer.trophies?.some((trophy) => trophy.name === 'Explore the Valley');
      if (!hasValleyTrophy) {
        try {
          const masterTrophies = await loadMasterTrophies();
          const trophyResult = await earnTrophy(playerId, 'Explore the Valley', 1, updatedPlayer, masterTrophies, setCurrentPlayer);
          if (trophyResult.success) {
            showNotification('Message', { title: strings[7002], message: strings[7021] });
          } else {
            console.warn('⚠️ Failed to award valley trophy:', trophyResult.error);
          }
        } catch (error) {
          console.error('❌ Error awarding valley trophy:', error);
        }
      }
    }

    // Region transition notification
    if (!viewOnly && strings && fromRegion !== toRegion) {
      if (toRegion) {
        showNotification('Travel', {
          title: strings[10185] || 'Elsinore',
          message: `${strings[10182] || 'You are entering '}${toRegion}.`,
        });
      } else if (fromRegion) {
        showNotification('Travel', {
          title: strings[10185] || 'Elsinore',
          message: `${strings[10183] || 'You are leaving '}${fromRegion}.`,
        });
      }
    }

    // ---------------------------------------------------------------- camera
    const tuning = await loadGlobalTuning();
    const TILE_SIZE = playersInGridManager.tileSize || tuning?.closeZoom || 40;
    const cameraCoord = toGridCoord ?? updatedPlayer.homesteadGridCoord;
    const parsed = parseGridCoord(cameraCoord);
    const gridPosition = parsed ? parsed.gridPosition : { row: 0, col: 0 };
    const settlementPosition = parsed ? parsed.settlementPosition : { row: 0, col: 0 };
    if (!parsed) {
      console.warn(`⚠️ [GRID TRANSITION] No gridCoord for grid ${toGridId}; camera uses (0,0) offsets`);
    }

    await centerCameraOnPlayer(
      { x: finalX, y: finalY },
      TILE_SIZE,
      1,    // zoomScale
      0,    // retryCount
      gridPosition,
      settlementPosition,
      true  // instant for grid transitions
    );

    if (updateStatus && viewOnly) {
      updateStatus((strings?.[10022] || "{name}'s homestead, as last saved. Look around: nothing here can be changed.").replace('{name}', ownerUsername || '?'));
    } else if (updateStatus && gtype) {
      updateGridStatus(gtype, ownerUsername ?? null, updateStatus, updatedPlayer, toGridId);
    }

    if (hopFrom) {
      hopOffSignpost({
        gridId: toGridId, playerId, signpost: hopFrom, preferred: { x: resolved.x, y: resolved.y },
        masterResources, currentPlayer: updatedPlayer,
      }).catch((err) => console.error('❌ [ARRIVAL] hop off the signpost failed:', err));
    }

    return { x: finalX, y: finalY, toGridId, gtype, updatedPlayer };
  };

  /**
   * A SEAMLESS crossing by hand-over (docs/seamless-world.md): the grid walked into is already drawn
   * as a ring grid and the grid walked out of is already drawn as the live one, so nothing is built.
   * The two pictures swap places (liveDisplay.js), the stores are seeded from what the ring holds, React
   * is told in one synchronous commit, and the frame of reference moves a grid. No fade, no awaited
   * request; the board holds one frame at most while React's own lists (NPCs, the player) catch up.
   * Returns what `arrive` returns, or null when the hand-over cannot be done (the caller re-seeds).
   */
  const handOver = async ({ grid, location, ownerUsername }) => {
    const entry = WorldRing.entryFor(target.gridCoord);
    if (!canHandOver() || !entry?.ready || fromGridCoord == null || !fromGridId || !isNum(arrival.x) || !isNum(arrival.y)) return null;
    const t0 = performance.now();
    const masterResources = await loadMasterResources(); // both long loaded: nothing below waits on the network
    const tuning = await loadGlobalTuning();
    // the next grid's picture, whole: if the player got here before it was finished, it is finished now
    // (tens of ms, once) rather than re-seeding the whole board
    const whole = await WorldRing.finishDisplay(target.gridCoord);
    const tFinished = performance.now();
    // both pictures must be there to swap: this grid's, and the next grid's drawn whole. Else nothing is moved
    const mine = whole ? takeLive() : null;
    if (!mine) { console.warn(`🌍 [SEAMLESS] no hand-over (${whole ? 'the live picture could not be taken' : 'the next grid is not drawn yet'}): re-seeding`); return null; }
    const next = WorldRing.takeDisplay(target.gridCoord);
    if (!next) {
      giveLive(mine, { tileTypes: GlobalGridStateTilesAndResources.getTiles(), resources: GlobalGridStateTilesAndResources.getResources() });
      console.warn('🌍 [SEAMLESS] no hand-over (the next grid\'s picture could not be taken): re-seeding');
      return null;
    }
    const toGridId = String(grid._id);
    const finalX = arrival.x, finalY = arrival.y;
    const mergedLocation = { ...fromLocation, ...location, g: toGridId, x: finalX, y: finalY };
    const updatedPlayer = {
      ...currentPlayer,
      location: mergedLocation,
      hp: leave?.state?.hp ?? fromPC?.hp ?? currentPlayer.hp,
      maxhp: leave?.state?.maxhp ?? fromPC?.maxhp ?? currentPlayer.maxhp,
    };
    const toGridCoord = location.gridCoord;
    if (isNum(toGridCoord) && toGridCoord >= 0 && !isGridVisited(currentPlayer.gridsVisited, toGridCoord)) {
      updatedPlayer.gridsVisited = toServerFormat(markGridVisited(currentPlayer.gridsVisited, toGridCoord));
    }
    const fromRegion = fromLocation.region || null, toRegion = grid.region ?? location.region ?? null;
    if (toRegion && !(currentPlayer.regionsVisited || []).includes(toRegion)) {
      updatedPlayer.regionsVisited = [...(currentPlayer.regionsVisited || []), toRegion];
    }
    const npcData = grid.NPCsInGrid && typeof grid.NPCsInGrid === 'object' && 'npcs' in grid.NPCsInGrid
      ? grid.NPCsInGrid
      : { npcs: grid.NPCsInGrid || {}, lastUpdated: grid.NPCsInGridLastUpdated || 0 };
    const a = parseGridCoord(fromGridCoord), b = parseGridCoord(toGridCoord);
    const dc = a && b ? (b.settlementCol * 8 + b.gridCol) - (a.settlementCol * 8 + a.gridCol) : 0;
    const dr = a && b ? (b.settlementRow * 8 + b.gridRow) - (a.settlementRow * 8 + a.gridRow) : 0;

    let seenFrom = null;
    holdRender();
    try {
      // 1. the pictures swap: this grid's sprites go to the ring, the next grid's come to the live layers
      WorldRing.adoptLive(fromGridCoord, {
        tiles: GlobalGridStateTilesAndResources.getTiles(),
        resources: GlobalGridStateTilesAndResources.getResources(),
        npcs: NPCsInGridManager.getNPCsInGrid(fromGridId),
        parts: mine,
      });
      hideLiveActors();
      giveLive(next, { tileTypes: entry.tiles, resources: entry.resources });

      // 2. the stores, as seedGridFromBundle seeds them, from what the ring already holds
      leaveViewOnly();
      GlobalGridStateTilesAndResources.setGridMeta({
        gridId: toGridId,
        gridType: grid.gridType ?? null,
        gridCoord: grid.gridCoord ?? null,
        templateKey: grid.templateKey ?? null,
        ownerId: grid.ownerId ? String(grid.ownerId?._id ?? grid.ownerId) : null,
        ownerUsername: ownerUsername ?? null,
        isFTUECave: !!grid.isFTUECave,
        region: grid.region ?? null,
        settlementId: grid.settlementId ? String(grid.settlementId) : null,
        frontierId: grid.frontierId ? String(grid.frontierId) : null,
      });
      GlobalGridStateTilesAndResources.setTiles(entry.tiles);
      GlobalGridStateTilesAndResources.setResources(entry.resources);
      await NPCsInGridManager.initializeFromData(toGridId, npcData);
      await playersInGridManager.initializeForPlayer(toGridId, { ...updatedPlayer, _id: playerId });
      playersInGridManager.updatePC(toGridId, playerId, { position: { x: finalX, y: finalY } }, { animate: false });
      // the step itself: on from where the avatar is SEEN, which is now a grid away in this grid's numbers.
      // Started BEFORE React commits, so every draw of the player from here on (the commit's own, the
      // animation loop's) and the camera that follows it use this grid's numbers. A step started later
      // picked up the last step's leftover position in the OLD grid's numbers and swept the camera
      // across the whole grid (animateAcrossGrids)
      seenFrom = animateAcrossGrids(playerId, fromPosition, { x: -dc * 64, y: -dr * 64 }, { x: finalX, y: finalY }, playersInGridManager.tileSize);
      // one synchronous commit: the renderers' effects see the handed-over arrays arrive and keep the sprites.
      // The player's record and the NPC list go in the SAME commit (the stores queued them a moment ago at
      // normal priority, which lands a render later: a render with this grid's id and no player in it)
      flushSync(() => {
        setGrid(entry.tiles);
        setTileTypes(entry.tiles);
        setResources(entry.resources);
        setGridId(toGridId);
        setCurrentPlayer(updatedPlayer);
        playersInGridManager.syncReact(toGridId, { replace: true });
        NPCsInGridManager.syncReact(toGridId);
      });
      localStorage.setItem('player', JSON.stringify(updatedPlayer));
      localStorage.setItem('gridId', toGridId);

      // 3. the frame of reference: the world's origin is the live grid's corner, and it just moved a grid
      addFieldShift(dc * 64, dr * 64);
      WorldRing.setCentre(toGridCoord, grid.gridType, { playerId, frontierId: currentPlayer.frontierId || fromLocation.f });
      // the camera stays on the avatar where it is SEEN (mid-step), never on the tile it is heading for
      const followSeen = () => { const at = getVisualPosition(playerId) || { x: finalX, y: finalY }; PixiCamera.follow(at.x, at.y); };
      followSeen();
      WorldRing.placeDisplay();
      await waitForFrames(1); // React's own, non-urgent updates land (the NPC figures)
      followSeen();
      WorldRing.placeDisplay();
    } finally {
      releaseRender();
    }
    if (process.env.NODE_ENV !== 'production') {
      const t1 = performance.now();
      const at = (p) => (p ? `(${Math.round(p.x * 100) / 100}, ${Math.round(p.y * 100) / 100})` : 'nowhere');
      console.log(`🌍 [SEAMLESS] crossed by hand-over: ${Math.round(t1 - tFinished)} ms (of it one held frame)${tFinished - t0 > 2 ? `, after ${Math.round(tFinished - t0)} ms finishing the next grid` : ''}; the step runs ${at(seenFrom)} to (${finalX}, ${finalY})`);
    }
    // a tap that pointed into this grid carries on to it (PlayerMovement); a held key simply keeps stepping
    setTimeout(() => continueAfterCrossing(dc, dr), 0);

    // 4. everything that need not be in that frame
    try {
      if (masterResources?.length && entry.resources.length) {
        farmState.initializeAndProcessCompleted({ resources: entry.resources, gridId: toGridId, setResources, masterResources })
          .catch((err) => console.error('🌾 [FarmState] load-time conversion failed:', err));
        farmState.startSeedTimer({ gridId: toGridId, setResources, masterResources });
      }
      ambientVFXManager.setStoryFlags(updatedPlayer.storyFlags);
      ambientVFXManager.onGridEnter(updatedPlayer.location, entry.tiles[0]?.length || 64, entry.tiles.length || 64, tuning?.closeZoom || playersInGridManager.tileSize);
      soundManager.onGridEnter(updatedPlayer.location);
      // the atlas pages of this grid AND of the ring stay on the GPU; the rest are let go
      const ring = WorldRing.getEntries().filter((e) => e.ready);
      prepareAtlasForGrid(gridTypes([entry.resources, ...ring.map((e) => e.resources)].flat(), [...Object.values(npcData.npcs || {}), ...ring.flatMap((e) => e.npcs)]), masterResources);
    } catch (sideError) {
      console.warn('⚠️ [SEAMLESS] after-crossing step failed:', sideError);
    }
    const gtype = location.gtype || grid.gridType || '';
    if (gtype.startsWith('valley') && strings && !currentPlayer.trophies?.some((trophy) => trophy.name === 'Explore the Valley')) {
      loadMasterTrophies()
        .then((masterTrophies) => earnTrophy(playerId, 'Explore the Valley', 1, updatedPlayer, masterTrophies, setCurrentPlayer))
        .then((result) => { if (result?.success) showNotification('Message', { title: strings[7002], message: strings[7021] }); })
        .catch((error) => console.error('❌ Error awarding valley trophy:', error));
    }
    if (strings && fromRegion !== toRegion) {
      if (toRegion) showNotification('Travel', { title: strings[10185] || 'Elsinore', message: `${strings[10182] || 'You are entering '}${toRegion}.` });
      else if (fromRegion) showNotification('Travel', { title: strings[10185] || 'Elsinore', message: `${strings[10183] || 'You are leaving '}${fromRegion}.` });
    }
    // the status line only says so when the KIND of place changes (town to valley), not at every border
    if (updateStatus && gtype && gtype !== (fromLocation.gtype || '')) updateGridStatus(gtype, ownerUsername ?? null, updateStatus, updatedPlayer, toGridId);
    return { x: finalX, y: finalY, toGridId, gtype, updatedPlayer };
  };

  /**
   * The deferred `enter-grid` of a no-fade crossing was refused: put the
   * player back on the previous grid/tile through the fade path.
   */
  const revert = (error, updatedPlayer) => {
    const status = error?.response?.status;
    const statusMsg = status === 403 ? 10020 : 105;
    console.error('❌ [GRID TRANSITION] enter-grid refused after a no-fade crossing; reverting:', error?.response?.data || error.message);
    locationChangeManager.release(lock);
    if (updateStatus) updateStatus(statusMsg);
    if (fromGridCoord == null) return;

    const back = { type: 'coord', gridCoord: fromGridCoord, ...(fromPosition || {}) };
    changePlayerLocation(
      updatedPlayer,
      back,
      setCurrentPlayer,
      setGridId,
      setGrid,
      setTileTypes,
      setResources,
      updateStatus,
      closeAllPanels,
      bulkOperationContext,
      strings,
      transitionFadeControl,
      { noPrefetch: true, ...(fromPosition || {}) }
    ).then((reverted) => {
      if (!reverted) console.error('❌ [GRID TRANSITION] Revert to the previous grid failed');
      else if (updateStatus) updateStatus(statusMsg);
    });
  };

  try {
    try {
      farmState.stopSeedTimer();
      if (!seamless) ambientVFXManager.onGridLeave(); // seamless: the same ambient effect carries on across the border (onGridEnter swaps it only if the next grid's differs)
      soundManager.onGridLeave();
    } catch (timerError) {
      console.warn('⚠️ [CLEANUP] Error stopping timers:', timerError);
    }

    // ================================================================ no-fade crossing (§4.3)
    if (prefetched) {
      const { grid, ownerUsername } = prefetched;
      const toGridId = String(grid._id);
      // The prefetch bundle has no `location`; build it the way the server will
      // (gridResolver.setPlayerLocation) from the grid document.
      const location = {
        g: toGridId,
        s: grid.settlementId ? String(grid.settlementId) : (fromLocation.s ?? null),
        f: grid.frontierId ? String(grid.frontierId) : (fromLocation.f ?? null),
        gridCoord: grid.gridCoord ?? target.gridCoord,
        gtype: grid.gridType,
        region: grid.region ?? null,
      };

      // TEMPORARY (see startFade above): the cached crossing is faster than the fade-to-black
      // (TransitionContext), so wait for black before swapping grids or the overlay never becomes visible.
      phase('fading out');
      await fadeToBlackDone;
      phase(seamless ? 'handing the grids over' : 'seeding the prefetched grid');
      let arrived = seamless ? await handOver({ grid, location, ownerUsername: ownerUsername ?? null }) : null;
      if (arrived) {
        // crossed by hand-over: nothing was rebuilt, nothing more to do before the commit below
      } else if (seamless) {
        // the next grid's picture was not whole yet: re-seed behind a held frame (the first prototype's crossing)
        phase('re-seeding (no hand-over)');
        let crossedBy = null;
        holdRender();
        try {
          // the grid being left stays on screen as part of the ring: keep its live picture before the stores are re-seeded
          if (fromGridCoord != null && fromGridId) {
            WorldRing.adoptLive(fromGridCoord, {
              tiles: GlobalGridStateTilesAndResources.getTiles(),
              resources: GlobalGridStateTilesAndResources.getResources(),
              npcs: NPCsInGridManager.getNPCsInGrid(fromGridId),
            });
          }
          arrived = await arrive({ grid, location, spawn: null, ownerUsername: ownerUsername ?? null });
          WorldRing.setCentre(location.gridCoord, grid.gridType, { playerId, frontierId: currentPlayer.frontierId || fromLocation.f });
          await waitForFrames(2);          // React draws the new grid's ground, resources and NPCs
          await WorldRing.prepareDisplay(); // and the ring is complete around it
          // the step itself: from the tile left behind (now just outside this grid) onto the arrival tile
          const a = parseGridCoord(fromGridCoord), b = parseGridCoord(location.gridCoord);
          if (fromPosition && a && b) {
            const dc = (b.settlementCol * 8 + b.gridCol) - (a.settlementCol * 8 + a.gridCol);
            const dr = (b.settlementRow * 8 + b.gridRow) - (a.settlementRow * 8 + a.gridRow);
            // from the tile left, in this grid's numbers; never from the last step's leftover in the old grid's
            animateAcrossGrids(playerId, fromPosition, { x: -dc * 64, y: -dr * 64 }, { x: arrived.x, y: arrived.y }, playersInGridManager.tileSize);
            crossedBy = { dc, dr };
          }
        } finally {
          releaseRender();
        }
        if (crossedBy) setTimeout(() => continueAfterCrossing(crossedBy.dc, crossedBy.dr), 0);
      } else {
        arrived = await arrive({ grid, location, spawn: null, ownerUsername: ownerUsername ?? null });

        // TEMPORARY (see startFade above): let the new grid settle for a few frames, then lift the fade.
        await waitForFrames(3);
        endFade();
      }

      // Commit without awaiting: target carries the arrival tile, leave the from-grid state.
      phase('arrived, waiting for the server to confirm (enter-grid)');
      const commitStarted = performance.now();
      enterGrid(playerId, { ...target, x: arrived.x, y: arrived.y }, leave, currentPlayer.frontierId || fromLocation.f).then(
        () => {
          locationChangeManager.release(lock);
          if (seamless && fromGridCoord != null) WorldRing.refresh(fromGridCoord); // its bundle again, now the server has how it was left
          console.log(`🎉 [GRID TRANSITION] Entered grid ${arrived.toGridId} (${arrived.gtype}) at (${arrived.x}, ${arrived.y}) [prefetched, committed in ${Math.round(performance.now() - commitStarted)} ms]`);
        },
        (error) => revert(error, arrived.updatedPlayer)
      );
      return true;
    }

    // ================================================================ fade crossing (§4.2)
    if (updateStatus) updateStatus('Loading ...');

    // The ONE awaited request. Resolve before touching any store so a refused
    // move (403 not-your-homestead, 404) leaves the player exactly where they were.
    phase('waiting for the server (enter-grid)');
    let bundle;
    try {
      bundle = await enterGrid(playerId, target, leave, currentPlayer.frontierId || fromLocation.f);
    } catch (error) {
      restoreLeave();
      return fail(enterGridErrorStatus(error, strings), error);
    }

    const { grid, location, spawn, ownerUsername } = bundle || {};
    if (!grid?._id || !Array.isArray(grid.tiles) || grid.tiles.length === 0 || !Array.isArray(grid.resources) || !location) {
      return fail(105, new Error('enter-grid returned an incomplete bundle'));
    }

    if (updateStatus) updateStatus('Entering ...');

    phase('seeding the grid');
    const arrived = await arrive({ grid, location, spawn, ownerUsername });

    // Persist the arrival x/y; not awaited (the 30 s tick and unload also cover it)
    playersInGridManager.flushState(); // stands down on someone else's homestead (Utils/viewOnly.js)

    // Let PixiJS render a few frames at the new camera position before fading up
    await waitForFrames(3);
    endFade();
    locationChangeManager.release(lock);

    console.log(`🎉 [GRID TRANSITION] Entered grid ${arrived.toGridId} (${arrived.gtype}) at (${arrived.x}, ${arrived.y})`);
    return true;
  } catch (error) {
    return fail(105, error, { fade: true });
  }
};

/**
 * Tiles + resources + meta of the LOADED grid, from the in-memory store.
 * Kept for Utils/debug.js (timers dump). Grid loads go through enter-grid;
 * nothing on the client fetches a grid document any more (that route is the editor's).
 */
export async function fetchGridData(gridId, updateStatus) {
  const meta = GlobalGridStateTilesAndResources.getGridMeta();
  if (gridId && meta && meta.gridId !== String(gridId)) {
    console.warn(`fetchGridData: ${gridId} is not the loaded grid (${meta.gridId}); returning nothing`);
    if (updateStatus) updateStatus('Grid data is only available for the current grid');
    return {};
  }
  return {
    ...(meta || {}),
    _id: meta?.gridId ?? gridId,
    tiles: GlobalGridStateTilesAndResources.getTiles(),
    resources: GlobalGridStateTilesAndResources.getResources(),
  };
}

/**
 * Status-bar message for the grid the player just entered.
 * `ownerUsername` comes from the enter-grid bundle (homesteads only); when it
 * is not supplied, the grid meta / player's own gridId decide "home" vs visit.
 */
export function updateGridStatus(gridType, ownerUsername, updateStatus, currentPlayer = null, gridId = null) {
  if (!updateStatus) return;

  switch (gridType) {
    case 'homestead': {
      const meta = GlobalGridStateTilesAndResources.getGridMeta();
      const playerId = currentPlayer ? String(currentPlayer._id || currentPlayer.playerId || '') : '';
      const isOwn =
        (ownerUsername && currentPlayer && ownerUsername === currentPlayer.username) ||
        (gridId && currentPlayer?.gridId && String(gridId) === String(currentPlayer.gridId)) ||
        (meta && gridId && meta.gridId === String(gridId) && meta.ownerId && meta.ownerId === playerId);
      if (isOwn) {
        updateStatus(112); // "Welcome home."
        return;
      }
      const name = ownerUsername || meta?.ownerUsername || 'Unknown';
      updateStatus(`Welcome to ${name}'s homestead.`);
      break;
    }
    case 'town':
      updateStatus(14); // Town view
      break;
    case 'valley0':
    case 'valley1':
    case 'valley2':
    case 'valley3':
      updateStatus(16);
      break;
    case 'settlement':
      updateStatus(12); // Settlement view
      break;
    case 'frontier':
      updateStatus(13); // Frontier view
      break;
    default:
      break;
  }
}

/** Helper to get tiles in line of sight between two points using Bresenham's algorithm **/
export function getLineOfSightTiles(start, end) {
    const tiles = [];
    let x0 = Math.floor(start.x);
    let y0 = Math.floor(start.y);
    const x1 = Math.floor(end.x);
    const y1 = Math.floor(end.y);

    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    let prevX = x0;
    let prevY = y0;

    while (true) {
        // Don't include the start or end positions
        if ((x0 !== Math.floor(start.x) || y0 !== Math.floor(start.y)) &&
            (x0 !== x1 || y0 !== y1)) {
            tiles.push({ x: x0, y: y0 });

            // Check if we moved diagonally - if so, add the two adjacent tiles
            // to prevent line of sight going through corners
            if (prevX !== x0 && prevY !== y0) {
                tiles.push({ x: prevX, y: y0 }); // Vertical neighbor of previous position
                tiles.push({ x: x0, y: prevY }); // Horizontal neighbor of current position
            }
        }

        if (x0 === x1 && y0 === y1) break;

        prevX = x0;
        prevY = y0;

        const e2 = 2 * err;
        if (e2 > -dy) {
            err -= dy;
            x0 += sx;
        }
        if (e2 < dx) {
            err += dx;
            y0 += sy;
        }
    }

    return tiles;
}

/** Helper to check if a position falls within a wall's footprint **/
// Trees block sight for NPC talk and combat the way walls do (they already block routing).
// Fruit trees are passable farmplots, so only the impassable ones count.
const isSightBlockingTree = (r) => r.passable === false && typeof r.type === 'string' && /Tree$/.test(r.type);
const blocksSight = (r, trees) => r.action === 'wall' || r.action === 'door' || (trees && isSightBlockingTree(r));

/**
 * Is the straight line between two tiles blocked? Walls and doors always block; with
 * `{ trees: true }` impassable trees block too (NPC interaction and combat, not resource
 * clicks, so a tree behind a tree can still be chopped). A multi-tile blocker blocks its
 * whole footprint: its shadow tiles (AppInit.enrichGridResources: anchor x..x+size-1,
 * y-size+1..y) resolve to the anchor through parentAnchorKey.
 */
export function isWallBlocking(start, end, { trees = false } = {}) {
    const resources = GlobalGridStateTilesAndResources.getResources() || [];
    const lineOfSightTiles = getLineOfSightTiles(start, end);
    if (lineOfSightTiles.length === 0) return false;

    const byTile = new Map();
    for (const r of resources) {
        if (!r) continue;
        const key = `${r.x},${r.y}`;
        const list = byTile.get(key);
        if (list) list.push(r); else byTile.set(key, [r]);
    }
    const anchorOf = (shadow) => {
        const m = /^(.*)[-_](\d+)[-_](\d+)$/.exec(shadow.parentAnchorKey || '');
        if (!m) return null;
        return (byTile.get(`${m[2]},${m[3]}`) || []).find((r) => r.type === m[1]) || null;
    };

    for (const tile of lineOfSightTiles) {
        for (const r of byTile.get(`${tile.x},${tile.y}`) || []) {
            const src = r.type === 'shadow' ? anchorOf(r) : r;
            if (src && blocksSight(src, trees)) return true;
        }
    }
    return false;
}
