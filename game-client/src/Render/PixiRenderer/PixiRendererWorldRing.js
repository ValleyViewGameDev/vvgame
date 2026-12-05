/**
 * PixiRendererWorldRing: draws the grids around the one the player is in, so the world reads as one
 * continuous place (the seamless world, docs/seamless-world.md). The data is World/WorldRing.js; the
 * live grid is still drawn by PixiRenderer, at the world origin.
 *
 * Each ring grid is drawn a whole grid away from the origin, in the live grid's own layer order:
 *   - a group in the `ring-ground` layer (just over the live tiles): its GROUND, one sprite a cell
 *     from the shared look cache; its STEP STONES; its FIELD effects (the water's shimmer, the live
 *     grid's shader over this grid's own mask: PixiRendererTileFX.buildFields);
 *   - its OBJECTS (resources through resourceSprites.js, the live grid's builder, and its NPCs as
 *     plain sprites where they stood): one y-sorted container that is a child of the board's
 *     `objects` layer. It sorts as ONE thing there: a grid to the north behind everything in the
 *     live grid, a grid to the south in front. East and west sort behind.
 *
 * A grid's sprites are built ONCE. At a crossing they are not rebuilt but handed over
 * (liveDisplay.js): the ring gives the live layers the grid walked into (`take`), and is given the
 * live grid's own sprites for the grid walked out of (an entry's `parts`), assembled here as is.
 *
 * Cost: a grid is ~4,100 ground sprites and up to ~2,800 resources. So a ring grid is built only when
 * the view comes near it, a few ms of it a frame (BUILD_MS) and hidden until it is whole; hidden
 * whole while off screen; culled sprite by sprite while on it; and dropped again when the view is far
 * and more than MAX_BUILT are held. All of it is hidden at settlement and frontier zoom.
 *
 * Where the drawn world ends it FADES into the board's green (ringFade.js): a band over the outer
 * edge of each ring grid's side that faces nothing drawn (WorldRing.fadeSides), on top of everything
 * else of that grid.
 */
import { useEffect, useRef, useState } from 'react';
import { Container, Sprite } from 'pixi.js-legacy';
import WorldRing, { GRID_TILES } from '../../World/WorldRing';
import { isSeamlessWorldOn, onSeamlessWorldChange } from '../../World/seamlessWorld';
import GlobalGridStateTilesAndResources from '../../GridState/GlobalGridStateTilesAndResources';
import { generateTileTexture } from './PixiRendererTileTextures';
import { indexWalls } from './PixiRendererWalls';
import { loadResourceArt, buildResourceSprite } from './resourceSprites';
import { buildFields, updateField, destroyFields } from './PixiRendererTileFX';
import { addStepStones } from './PixiRendererStepStones';
import { addGrouped } from './liveDisplay';
import { footprintOf } from '../../Utils/footprint';
import { npcSize } from '../../Utils/npcFootprint';
import PixiCamera from './PixiCamera';
import { buildFade, backdropRgb } from './ringFade';

const BUILD_MARGIN = 20;    // tiles: start building a ring grid when the view comes this near it
const SHOW_MARGIN = 8;      // tiles: a built grid is shown when the view is this near (tall art reaches past its tile)
const KEEP_MARGIN = 40;     // tiles: a built grid further than this from the view may be dropped ...
const MAX_BUILT = 4;        // ... once more than this many are held
const TRIM_AFTER_MS = 8000; // ... and it has been that far for this long (never in the moments around a crossing)
const BUILD_MS = 6;         // ms of building a frame, all of it on ONE grid: the nearest to the middle of the view
const TILE_MARGIN = 2;
const RESOURCE_MARGIN = 6;
const BEHIND = -100000;     // the zIndex of a ring grid's objects in the `objects` layer: behind the live grid ...
const IN_FRONT = 100000;    // ... or, for a grid to the south, in front of it
const OVER_ALL = 1e9;       // the zIndex of a ring grid's fade among its own objects: over every one of them

const layerNamed = (app, name) => app?.stage?.children?.find((c) => c.name === 'world')?.children?.find((c) => c.name === name) || null;
const rectOf = (obj) => {
  const res = obj.__res;
  if (!res || !Number.isFinite(res.x) || !Number.isFinite(res.y)) return { obj, x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity };
  const { w, h } = footprintOf(res);
  return { obj, x0: res.x, x1: res.x + w - 1, y0: res.y - h + 1, y1: res.y };
};

export default function PixiRendererWorldRing({ app, TILE_SIZE, masterResources, isDeveloper, zoomedOut, gridId, playerId, frontierId, loaders }) {
  const [switchOn, setSwitchOn] = useState(isSeamlessWorldOn());
  const displays = useRef(new Map()); // gridCoord -> display (see `open`)
  const live = useRef({});
  live.current = { TILE_SIZE, masterResources, loaders, zoomedOut };

  useEffect(() => onSeamlessWorldChange(setSwitchOn), []);

  // Where the ring is centred: the grid the player is in. changePlayerLocation calls setCentre itself the
  // moment the player lands (so the ring is in place before the next frame); this covers boot, a zoom
  // back in and the switch being flipped.
  // (the grid's meta is a module store, not React state: read on every render, so the effect follows it)
  const meta = GlobalGridStateTilesAndResources.getGridMeta();
  const here = meta && String(meta.gridId) === String(gridId) ? meta : null;
  const hereCoord = here?.gridCoord ?? null, hereType = here?.gridType ?? null;
  const metaMatches = !!here;
  useEffect(() => {
    if (!switchOn || !isDeveloper) { WorldRing.setCentre(null, null, { playerId, frontierId, masterResources }); return; }
    // Mid grid-change the stores already describe the next grid while React still holds the last one's id
    // (or the other way round). That is not "no grid": leave the ring as it is. Dropping it here emptied
    // the whole ring at every re-seeded crossing, and every neighbour blinked out while it was fetched
    // and drawn again (owner 2026-12-02)
    if (!metaMatches) return;
    WorldRing.setCentre(hereCoord, hereType, { playerId, frontierId, masterResources });
  }, [switchOn, isDeveloper, metaMatches, hereCoord, hereType, playerId, frontierId, masterResources]);

  // while the ring is up, looking around (wheel, drag) may leave the live grid for its neighbours
  useEffect(() => {
    if (!app) return undefined;
    const widen = () => PixiCamera.setBoundsPad(WorldRing.hasRing() ? GRID_TILES : 0);
    widen();
    const stop = WorldRing.subscribe(widen);
    return () => { stop(); PixiCamera.setBoundsPad(0); };
  }, [app]);

  useEffect(() => {
    if (!app) return undefined;
    let lastKey = '';
    let lastTrim = 0;
    const farSince = new Map(); // gridCoord -> when the view was first seen far from it
    let fades = null;           // gridCoord -> 'N,E' (the sides that fade), worked out again whenever the ring changes
    let green = null;           // the colour behind the canvas, read with them

    const layers = () => {
      const world = app.stage?.children?.find((c) => c.name === 'world');
      const objectsLayer = layerNamed(app, 'objects');
      if (!world || world.destroyed || !objectsLayer) return null;
      let groundLayer = layerNamed(app, 'ring-ground');
      if (!groundLayer) {
        groundLayer = new Container(); groundLayer.name = 'ring-ground';
        const tilesAt = world.children.findIndex((c) => c.name === 'tiles');
        world.addChildAt(groundLayer, tilesAt >= 0 ? tilesAt + 1 : 0);
      }
      return { world, objectsLayer, groundLayer };
    };

    // an empty display for `entry`, in the layers but hidden until it is whole
    const open = (entry) => {
      const L = layers();
      if (!L) return null;
      const d = {
        coord: entry.gridCoord, version: entry.version, complete: false, dead: false, job: null, gx: null, gy: null,
        group: new Container(), ground: new Container(), stones: new Container(), fx: new Container(), objects: new Container(),
        tiles: [],     // the ground sprites
        resObjs: [],   // the resources' display objects (what a hand-over gives the live layers)
        extras: [],    // the NPC sprites: this display's own, never handed over
        things: [],    // resObjs and extras with their tile rectangles, for culling
        fields: [],
        fade: null, fadeKey: '', // the bands where the drawn world ends (ringFade.js), and what they were built for
      };
      d.group.addChild(d.ground, d.stones, d.fx);
      d.objects.sortableChildren = true;
      d.group.visible = false; d.objects.visible = false;
      L.groundLayer.addChild(d.group);
      L.objectsLayer.addChild(d.objects);
      displays.current.set(entry.gridCoord, d);
      return d;
    };

    const destroy = (coord) => {
      const d = displays.current.get(coord);
      if (!d) return;
      d.dead = true;
      setFade(d, '');
      destroyFields(d.fields);
      for (const c of [d.group, d.objects]) { c.parent?.removeChild(c); c.destroy({ children: true }); } // textures are shared: children only
      displays.current.delete(coord);
    };

    // The bands over this grid's sides that face nothing drawn. `sides` is 'N,E' or '': built once for
    // each answer (and tile size and colour), over every other object of the grid
    const setFade = (d, sides) => {
      const { TILE_SIZE: T } = live.current;
      const key = sides ? `${sides}|${T}|${green?.r},${green?.g},${green?.b}` : '';
      if (d.fadeKey === key) return;
      if (d.fade) { d.fade.parent?.removeChild(d.fade); d.fade.destroy({ children: true }); d.fade = null; } // the textures are shared: children only
      d.fadeKey = key;
      if (!key || d.dead) return;
      d.fade = buildFade(sides.split(','), T, green, GRID_TILES);
      d.fade.zIndex = OVER_ALL;
      d.objects.addChild(d.fade);
    };

    // its NPCs, standing where they were: a plain sprite each (no breath, no walk, no shadow)
    const addNpcs = (d, entry) => {
      const { TILE_SIZE: T, masterResources: master, loaders: load } = live.current;
      for (const npc of entry.npcs) {
        const row = master?.find((m) => m.type === npc.type);
        if (!row || row.action === 'spawn' || !row.filename) continue; // a Spawner is invisible
        load.loadSVGTexture(row.filename).then((texture) => {
          if (d.dead || !texture || texture.valid === false) return;
          const span = Number(row.artSpan) > 0 ? Number(row.artSpan) : 0;
          const { w, h } = npcSize({ ...row, ...npc });
          const scale = Number(row.artScale) > 0 ? Number(row.artScale) : 1;
          const size = span ? T * span : T * scale * ((w + h) / 2);
          const sprite = new Sprite(texture);
          sprite.anchor.set(0.5, span ? 1 - 0.5 / span : 0.5);
          sprite.width = size; sprite.height = size;
          sprite.x = (npc.x + (w - 1) / 2) * T + T / 2;
          sprite.y = (npc.y - (span ? 0 : (h - 1) / 2)) * T + T / 2;
          sprite.zIndex = npc.y + 0.5;
          d.extras.push(sprite);
          d.things.push({ obj: sprite, x0: npc.x, x1: npc.x + w - 1, y0: npc.y - h + 1, y1: npc.y });
          d.objects.addChild(sprite);
          lastKey = '';
        }).catch(() => {});
      }
    };

    // The grid just walked out of: its own live sprites, handed over (liveDisplay.js). Nothing is built.
    const assemble = (entry) => {
      const d = open(entry);
      if (!d) return null;
      const { TILE_SIZE: T } = live.current, parts = entry.parts;
      entry.parts = null; // they are this display's now
      d.tiles = parts.tiles;
      for (const s of d.tiles) { s.__col = Math.round(s.x / T); s.__row = Math.round(s.y / T); }
      d.group.removeChild(d.ground); d.ground.destroy();
      d.ground = parts.tileBox; // the live grid's ground, whole: one container, its sprites already in it
      d.ground.position.set(0, 0);
      d.group.addChildAt(d.ground, 0);
      d.resObjs = parts.objects;
      for (const obj of d.resObjs) { d.things.push(rectOf(obj)); d.objects.addChild(obj); }
      d.fields = parts.fields || [];
      for (const f of d.fields) d.fx.addChild(f.sprite);
      addStepStones(d.stones, entry.tiles, T);
      addNpcs(d, entry);
      d.complete = true;
      return d;
    };

    // A ring grid drawn from its data, a few ms a frame: ground, stones and fields, then the resources
    const start = (entry) => {
      const d = open(entry);
      if (!d) return null;
      const { masterResources: master, loaders: load } = live.current;
      const job = { step: 'ground', row: 0, at: 0, loaded: null };
      const artCtx = { wallIndex: indexWalls(entry.resources, master), masterResources: master, ...load };
      job.art = Promise.all(entry.resources.map((r) => loadResourceArt(r, artCtx).catch(() => null))).then((loaded) => { job.loaded = loaded; });
      d.job = job;
      return d;
    };

    // carry a display's build on until `deadline` (performance.now()); true when the display is whole
    const work = (d, entry, deadline) => {
      const job = d.job;
      if (!job) return true;
      const { TILE_SIZE: T, loaders: load } = live.current;
      if (job.step === 'ground') {
        const rows = entry.tiles.length, cols = entry.tiles[0]?.length || 0;
        while (job.row < rows) {
          for (let col = 0; col < cols; col++) {
            const texture = generateTileTexture(entry.tiles[job.row]?.[col] || 'g', job.row, col, entry.tiles);
            if (!texture) continue;
            const sprite = new Sprite(texture);
            sprite.x = col * T; sprite.y = job.row * T; sprite.width = T + 0.5; sprite.height = T + 0.5;
            sprite.__col = col; sprite.__row = job.row;
            d.tiles.push(sprite);
          }
          job.row += 1;
          if (performance.now() > deadline) return false;
        }
        addGrouped(d.ground, d.tiles); // grouped by texture, so the batcher draws it in a few calls
        job.step = 'stones';
      }
      if (job.step === 'stones') {
        addStepStones(d.stones, entry.tiles, T);
        job.step = 'fields';
        if (performance.now() > deadline) return false;
      }
      if (job.step === 'fields') {
        d.fields = buildFields(entry.tiles, T); // one mask a field type: the costly step for a grid with a lake
        for (const f of d.fields) d.fx.addChild(f.sprite);
        job.step = 'objects';
        if (performance.now() > deadline) return false;
      }
      if (job.step === 'objects') {
        if (!job.loaded) return false; // its art is still loading
        while (job.at < job.loaded.length) {
          const one = job.loaded[job.at++];
          const built = one && buildResourceSprite(one, T, load.emojiSpriteScale);
          if (built) {
            built.obj.zIndex = built.sortRow;
            built.obj.__res = one.resource; // what the live renderer keys a resource's sprite by, should this grid become the live one
            d.resObjs.push(built.obj);
            d.things.push(rectOf(built.obj));
            d.objects.addChild(built.obj);
          }
          if ((job.at & 63) === 0 && performance.now() > deadline) return false;
        }
        addNpcs(d, entry);
        d.job = null;
        d.complete = true;
        lastKey = '';
      }
      return true;
    };

    // every frame, before it is drawn. `finish`: no time budget for what is being built
    const tick = (finish = false) => {
      // no ring and nothing drawn for one (every player without the switch): nothing to do, and no layer is made
      if (!displays.current.size && !WorldRing.hasRing()) return;
      const L = layers();
      if (!L) return;
      const { world } = L;
      const { TILE_SIZE: T, zoomedOut: hidden } = live.current;
      const entries = WorldRing.getEntries();
      for (const coord of [...displays.current.keys()]) {
        const entry = entries.find((e) => e.gridCoord === coord);
        if (!entry || !entry.ready || entry.version !== displays.current.get(coord).version) destroy(coord);
      }
      if (!entries.length) return;
      if (!fades) {
        green = backdropRgb(app.view);
        fades = new Map(WorldRing.fadeSides().map((f) => [f.gridCoord, f.sides.join(',')]));
      }

      const scale = world.scale.x || 1, size = T * scale;
      const left = Math.floor(-world.x / size), top = Math.floor(-world.y / size);
      const right = Math.ceil((app.screen.width - world.x) / size), bottom = Math.ceil((app.screen.height - world.y) / size);
      const key = `${left},${top},${right},${bottom},${hidden ? 1 : 0}`;
      const moved = key !== lastKey;
      const now = performance.now(), deadline = finish ? Infinity : now + BUILD_MS;
      let building = false;
      // one grid is built at a time, the nearest to the middle of the view first: shared out between several,
      // each got a row a frame and none was whole for seconds (the far zoom shows all eight at once)
      const midX = (left + right) / 2, midY = (top + bottom) / 2;
      let turn = null, turnDist = Infinity;
      if (!finish) {
        for (const entry of entries) {
          const d = displays.current.get(entry.gridCoord);
          if (!d || !d.job) continue;
          const cx = entry.dc * GRID_TILES + GRID_TILES / 2, cy = entry.dr * GRID_TILES + GRID_TILES / 2;
          const dist = Math.max(Math.abs(cx - midX), Math.abs(cy - midY));
          if (dist < turnDist) { turnDist = dist; turn = d; }
        }
      }

      for (const entry of entries) {
        if (!entry.ready) continue;
        const gx = entry.dc * GRID_TILES, gy = entry.dr * GRID_TILES; // this grid's origin, in tiles from the live grid's
        const near = (m) => gx <= right + m && gx + GRID_TILES - 1 >= left - m && gy <= bottom + m && gy + GRID_TILES - 1 >= top - m;
        let d = displays.current.get(entry.gridCoord);
        if (!d && entry.parts) d = assemble(entry);
        if (!d && !hidden && near(BUILD_MARGIN)) d = start(entry);
        if (!d) continue;
        if (d.job) { if ((!finish && d !== turn) || !work(d, entry, deadline)) building = true; }
        if (d.gx !== gx || d.gy !== gy) {
          d.gx = gx; d.gy = gy;
          d.group.position.set(gx * T, gy * T); d.objects.position.set(gx * T, gy * T);
          d.objects.zIndex = entry.dr > 0 ? IN_FRONT : BEHIND + entry.dr;
        }
        const show = d.complete && !hidden && near(SHOW_MARGIN);
        const shown = d.group.visible;
        d.group.visible = show; d.objects.visible = show;
        if (!show) continue;
        setFade(d, fades.get(entry.gridCoord) || '');
        for (const f of d.fields) updateField(f, world, T, now); // the water's shader follows the camera and the clock
        if (!moved && shown) continue;
        // sprite by sprite, in this grid's own tiles
        const l = left - gx, r = right - gx, t = top - gy, b = bottom - gy;
        for (const s of d.tiles) s.renderable = s.__col >= l - TILE_MARGIN && s.__col <= r + TILE_MARGIN && s.__row >= t - TILE_MARGIN && s.__row <= b + TILE_MARGIN;
        for (const th of d.things) th.obj.renderable = th.x1 >= l - RESOURCE_MARGIN && th.x0 <= r + RESOURCE_MARGIN && th.y1 >= t - RESOURCE_MARGIN && th.y0 <= b + RESOURCE_MARGIN;
      }
      if (!building) lastKey = key;

      // more built than wanted: drop the ones the view has been far from for a while (they are rebuilt if it comes back)
      if (now - lastTrim > 1000) {
        lastTrim = now;
        for (const entry of entries) {
          const gx = entry.dc * GRID_TILES, gy = entry.dr * GRID_TILES;
          const far = !(gx <= right + KEEP_MARGIN && gx + GRID_TILES - 1 >= left - KEEP_MARGIN && gy <= bottom + KEEP_MARGIN && gy + GRID_TILES - 1 >= top - KEEP_MARGIN);
          if (!far || !displays.current.has(entry.gridCoord)) { farSince.delete(entry.gridCoord); continue; }
          if (!farSince.has(entry.gridCoord)) farSince.set(entry.gridCoord, now);
          if (displays.current.size > MAX_BUILT && now - farSince.get(entry.gridCoord) > TRIM_AFTER_MS) { destroy(entry.gridCoord); farSince.delete(entry.gridCoord); }
        }
      }
    };

    const onPrerender = () => tick(false);
    app.renderer.on('prerender', onPrerender);
    const stop = WorldRing.subscribe(() => { lastKey = ''; fades = null; });
    WorldRing.setDisplayHooks({
      // Finish the ring NOW: everything started is completed and its art placed (a crossing that re-seeds
      // holds the board still meanwhile, renderHold.js), then it is placed and culled for the next frame
      prepare: async () => {
        tick(true);
        await Promise.all([...displays.current.values()].map((d) => d.job?.art).filter(Boolean));
        tick(true);
      },
      // Place and cull the ring for the next frame (after a hand-over: the grid given to it is assembled here)
      place: () => { lastKey = ''; fades = null; farSince.clear(); tick(false); },
      // Make ONE ring grid whole now (the player is stepping into it): true when it is. Its art is waited
      // for (a moment at most: its pages are loaded with its bundle), the rest is built in one go
      finish: async (coord) => {
        const entry = WorldRing.entryFor(coord);
        if (!entry?.ready || !layers()) return false;
        let d = displays.current.get(entry.gridCoord);
        if (d && d.version !== entry.version) { destroy(entry.gridCoord); d = null; }
        if (!d) d = entry.parts ? assemble(entry) : start(entry);
        if (!d) return false;
        if (d.job) {
          if (!d.job.loaded) await Promise.race([d.job.art, new Promise((resolve) => setTimeout(resolve, 600))]);
          if (d.dead || !d.job || !d.job.loaded) return !!d.complete && !d.dead;
          work(d, entry, Infinity);
        }
        return d.complete && !d.dead;
      },
      // Hand a ring grid's sprites to the live layers: { tiles, objects, fields }, or null while it is not whole
      take: (coord) => {
        const d = displays.current.get(Number(coord));
        const entry = WorldRing.entryFor(coord);
        if (!d || !d.complete || !entry || entry.version !== d.version) return null;
        const parts = { tiles: d.tiles, tileBox: d.ground, objects: d.resObjs, fields: d.fields };
        d.group.removeChild(d.ground); // the ground goes whole, its sprites in it
        setFade(d, '');                // its fade is not part of the grid: the live grid never fades
        d.objects.removeChildren(); d.fx.removeChildren();
        for (const sprite of d.extras) sprite.destroy();
        d.tiles = []; d.resObjs = []; d.extras = []; d.things = []; d.fields = [];
        destroy(Number(coord));
        return parts;
      },
    });
    const all = displays.current;
    return () => {
      stop();
      WorldRing.setDisplayHooks(null);
      try { app.renderer?.off('prerender', onPrerender); } catch (e) { /* the renderer may be destroyed */ }
      for (const coord of [...all.keys()]) { try { destroy(coord); } catch (e) { /* the stage died with the app */ } }
      all.clear();
    };
  }, [app]);

  return null;
}
