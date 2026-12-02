/**
 * PixiRendererWorldRing: draws the grids around the one the player is in, so the world reads as one
 * continuous place (the continuous-world prototype, owner 2026-12-02; docs/seamless-world.md). The
 * data is World/WorldRing.js; the live grid is still drawn by PixiRenderer, at the world origin.
 *
 * Each ring grid is two containers placed a whole grid away from the origin:
 *   - its GROUND, in a `ring-ground` layer just over the live grid's tiles: one sprite a cell, the
 *     same looks from the same cache (PixiRendererTileTextures), so it batches with the live ground;
 *   - its OBJECTS (resources through resourceSprites.js, the live grid's own builder, and its NPCs
 *     as plain sprites where they stood), one y-sorted container that is a child of the board's
 *     `objects` layer. The container sorts as ONE thing there: a grid to the north behind everything
 *     in the live grid, a grid to the south in front of it. East and west sort behind, which is only
 *     wrong for wide art hanging over the border.
 *
 * Nothing in a ring grid is live: no ticking NPCs, no tile effects (water does not shimmer, step
 * stones are not laid), no overlays, no taps. It becomes live when the player walks into it.
 *
 * Cost: a grid is ~4,100 ground sprites and up to ~2,800 resources, so a ring grid is BUILT only when
 * the view comes near it, hidden whole while off screen, and culled sprite by sprite while on it (as
 * viewCulling does for the live grid). All of it is hidden when the board is zoomed out to the
 * settlement or the frontier.
 */
import { useEffect, useRef, useState } from 'react';
import { Container, Sprite } from 'pixi.js-legacy';
import WorldRing, { GRID_TILES } from '../../World/WorldRing';
import { isSeamlessWorldOn, onSeamlessWorldChange } from '../../World/seamlessWorld';
import GlobalGridStateTilesAndResources from '../../GridState/GlobalGridStateTilesAndResources';
import { generateTileTexture } from './PixiRendererTileTextures';
import { indexWalls } from './PixiRendererWalls';
import { loadResourceArt, buildResourceSprite } from './resourceSprites';
import { footprintOf } from '../../Utils/footprint';
import { npcSize } from '../../Utils/npcFootprint';
import PixiCamera from './PixiCamera';

const BUILD_MARGIN = 16;    // tiles: build a ring grid when the view comes this near it
const SHOW_MARGIN = 8;      // tiles: a built grid is shown when the view is this near (tall art reaches past its tile)
const TILE_MARGIN = 2;
const RESOURCE_MARGIN = 6;
const BEHIND = -100000;     // the zIndex of a ring grid's objects in the `objects` layer: behind the live grid ...
const IN_FRONT = 100000;    // ... or, for a grid to the south, in front of it

const layerNamed = (app, name) => app?.stage?.children?.find((c) => c.name === 'world')?.children?.find((c) => c.name === name) || null;

export default function PixiRendererWorldRing({ app, TILE_SIZE, masterResources, isDeveloper, zoomedOut, gridId, playerId, frontierId, loaders }) {
  const [switchOn, setSwitchOn] = useState(isSeamlessWorldOn());
  const displays = useRef(new Map()); // gridCoord -> { version, ground, objects, tiles: Sprite[], things: [{ obj, x0, x1, y0, y1 }] }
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
  useEffect(() => {
    const on = switchOn && isDeveloper && hereCoord != null;
    WorldRing.setCentre(on ? hereCoord : null, on ? hereType : null, { playerId, frontierId, masterResources });
  }, [switchOn, isDeveloper, hereCoord, hereType, playerId, frontierId, masterResources]);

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
    let pending = null; // while `prepare` runs: the art loads of what it builds

    const destroy = (coord) => {
      const d = displays.current.get(coord);
      if (!d) return;
      d.dead = true;
      for (const c of [d.ground, d.objects]) { c.parent?.removeChild(c); c.destroy({ children: true }); } // textures are shared: children only
      displays.current.delete(coord);
    };

    const build = (entry) => {
      const { TILE_SIZE: T, masterResources: master, loaders: load } = live.current;
      const objectsLayer = layerNamed(app, 'objects'), world = app.stage.children.find((c) => c.name === 'world');
      if (!objectsLayer || !world) return null;
      let groundLayer = layerNamed(app, 'ring-ground');
      if (!groundLayer) {
        groundLayer = new Container(); groundLayer.name = 'ring-ground';
        const tilesAt = world.children.findIndex((c) => c.name === 'tiles');
        world.addChildAt(groundLayer, tilesAt >= 0 ? tilesAt + 1 : 0);
      }
      const d = { version: entry.version, ground: new Container(), objects: new Container(), tiles: [], things: [], dead: false };
      d.objects.sortableChildren = true;

      // the ground: one sprite a cell, added grouped by texture so the batcher draws it in a few calls
      const byTexture = new Map();
      const rows = entry.tiles.length, cols = entry.tiles[0]?.length || 0;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const texture = generateTileTexture(entry.tiles[row]?.[col] || 'g', row, col, entry.tiles);
          if (!texture) continue;
          const sprite = new Sprite(texture);
          sprite.x = col * T; sprite.y = row * T; sprite.width = T + 0.5; sprite.height = T + 0.5;
          sprite.__col = col; sprite.__row = row;
          d.tiles.push(sprite);
          const group = byTexture.get(texture);
          if (group) group.push(sprite); else byTexture.set(texture, [sprite]);
        }
      }
      for (const group of byTexture.values()) for (const sprite of group) d.ground.addChild(sprite);

      // the resources, through the live grid's own builder
      const wallIndex = indexWalls(entry.resources, master);
      const artCtx = { wallIndex, masterResources: master, ...load };
      const placed = Promise.all(entry.resources.map((r) => loadResourceArt(r, artCtx).catch(() => null))).then((loaded) => {
        if (d.dead) return;
        for (const one of loaded) {
          const built = one && buildResourceSprite(one, T, load.emojiSpriteScale);
          if (!built) continue;
          built.obj.zIndex = built.sortRow;
          const { w, h } = footprintOf(one.resource);
          d.things.push({ obj: built.obj, x0: one.resource.x, x1: one.resource.x + w - 1, y0: one.resource.y - h + 1, y1: one.resource.y });
          d.objects.addChild(built.obj);
        }
        lastKey = ''; // cull the new sprites on the next frame
      });
      if (pending) pending.push(placed);

      // its NPCs, standing where they were: a plain sprite each (no breath, no walk, no shadow)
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
          d.things.push({ obj: sprite, x0: npc.x, x1: npc.x + w - 1, y0: npc.y - h + 1, y1: npc.y });
          d.objects.addChild(sprite);
          lastKey = '';
        }).catch(() => {});
      }

      groundLayer.addChild(d.ground);
      objectsLayer.addChild(d.objects);
      displays.current.set(entry.gridCoord, d);
      return d;
    };

    // every frame, before it is drawn: place, build what the view is near, hide and cull the rest
    const tick = (buildAll = false) => {
      const world = app.stage?.children?.find((c) => c.name === 'world');
      if (!world || world.destroyed) return;
      const { TILE_SIZE: T, zoomedOut: hidden } = live.current;
      const entries = WorldRing.getEntries();
      for (const coord of [...displays.current.keys()]) {
        const entry = entries.find((e) => e.gridCoord === coord);
        if (!entry || !entry.ready || entry.version !== displays.current.get(coord).version) destroy(coord);
      }
      if (!entries.length) return;

      const scale = world.scale.x || 1, size = T * scale;
      const left = Math.floor(-world.x / size), top = Math.floor(-world.y / size);
      const right = Math.ceil((app.screen.width - world.x) / size), bottom = Math.ceil((app.screen.height - world.y) / size);
      const key = `${left},${top},${right},${bottom},${hidden ? 1 : 0}`;
      const moved = key !== lastKey;
      let builtOne = false;

      for (const entry of entries) {
        if (!entry.ready) continue;
        const gx = entry.dc * GRID_TILES, gy = entry.dr * GRID_TILES; // this grid's origin, in tiles from the live grid's
        const near = (m) => gx <= right + m && gx + GRID_TILES - 1 >= left - m && gy <= bottom + m && gy + GRID_TILES - 1 >= top - m;
        let d = displays.current.get(entry.gridCoord);
        if (!d && !hidden && (buildAll === true || !builtOne) && near(BUILD_MARGIN)) { d = build(entry); builtOne = true; lastKey = ''; } // one a frame: a build is tens of ms
        if (!d) continue;
        if (d.gx !== gx || d.gy !== gy) {
          d.gx = gx; d.gy = gy;
          d.ground.position.set(gx * T, gy * T); d.objects.position.set(gx * T, gy * T);
          d.objects.zIndex = entry.dr > 0 ? IN_FRONT : BEHIND + entry.dr;
        }
        const show = !hidden && near(SHOW_MARGIN);
        const shown = d.ground.visible;
        d.ground.visible = show; d.objects.visible = show;
        if (!show || (!moved && shown && lastKey)) continue;
        // sprite by sprite, in this grid's own tiles
        const l = left - gx, r = right - gx, t = top - gy, b = bottom - gy;
        for (const s of d.tiles) s.renderable = s.__col >= l - TILE_MARGIN && s.__col <= r + TILE_MARGIN && s.__row >= t - TILE_MARGIN && s.__row <= b + TILE_MARGIN;
        for (const th of d.things) th.obj.renderable = th.x1 >= l - RESOURCE_MARGIN && th.x0 <= r + RESOURCE_MARGIN && th.y1 >= t - RESOURCE_MARGIN && th.y0 <= b + RESOURCE_MARGIN;
      }
      if (!builtOne) lastKey = key;
    };

    const onPrerender = () => tick(false);
    app.renderer.on('prerender', onPrerender);
    const stop = WorldRing.subscribe(() => { lastKey = ''; });
    // A crossing holds the board still while the grids swap (renderHold.js) and asks for the ring to be
    // complete before the next frame: everything near the view built now, its art placed
    WorldRing.setDisplayPreparer(async () => {
      pending = [];
      try { tick(true); await Promise.all(pending); } finally { pending = null; }
      tick(false);
    });
    const all = displays.current;
    return () => {
      stop();
      WorldRing.setDisplayPreparer(null);
      try { app.renderer?.off('prerender', onPrerender); } catch (e) { /* the renderer may be destroyed */ }
      for (const coord of [...all.keys()]) { try { destroy(coord); } catch (e) { /* the stage died with the app */ } }
      all.clear();
    };
  }, [app]);

  return null;
}
