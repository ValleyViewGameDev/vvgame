/**
 * liveDisplay: hand a grid's drawn sprites between the LIVE board and the ring of grids drawn around
 * it, instead of rebuilding them (the seamless world, docs/seamless-world.md, 2026-12-02).
 *
 * A grid's ground is ~4,100 sprites and its resources up to ~2,800. The first prototype re-seeded the
 * live grid at every crossing: the renderers threw all of that away and built the next grid's again,
 * while the ring built the grid just left a second time, behind a held frame. Nothing needs building:
 * the grid walked INTO is already drawn (as a ring grid) and the grid walked OUT OF is already drawn
 * (as the live one). So a crossing only moves containers' children:
 *
 *   takeLive()                 the live grid's ground (its sprites AND the one container they sit in,
 *                              moved whole), resource sprites and water fields, taken out of the live
 *                              layers (the renderers forget them);
 *   giveLive(parts, identity)  another grid's, put into the live layers. `identity` is the very
 *                              `tileTypes` and `resources` arrays the stores are about to be seeded
 *                              with: the renderers' effects see those arrays arrive and skip rebuilding.
 *
 * The renderers register how (PixiRenderer: `board`; PixiRendererTileFX: `fields`). With either
 * missing, takeLive returns null and the crossing falls back to re-seeding.
 *
 * `fieldShift`: the world's origin is the live grid's corner, so it jumps a grid at every crossing.
 * Shaders that paint in world space (the water) add this running offset, in tiles, so their pattern
 * carries on across the border instead of jumping with the origin.
 */
const hooks = { board: null, fields: null };

/** A renderer says how its part is taken and given: { take(), give(part, identity), hideActors?() }. Returns the unregister. */
export function registerLiveHooks(part, fns) {
  hooks[part] = fns;
  return () => { if (hooks[part] === fns) hooks[part] = null; };
}

export const canHandOver = () => !!(hooks.board && hooks.fields);

/** { tiles: Sprite[], tileBox: Container (holding them), objects: DisplayObject[], fields: [] } taken out of the live layers, or null. */
export function takeLive() {
  if (!canHandOver()) return null;
  const board = hooks.board.take();
  if (!board) return null;
  return { tiles: board.tiles, tileBox: board.tileBox, objects: board.objects, fields: hooks.fields.take() || [] };
}

/** Put `parts` into the live layers as the grid whose stores hold exactly `identity.tileTypes` / `identity.resources`. */
export function giveLive(parts, identity) {
  if (!canHandOver()) return false;
  hooks.board.give(parts, identity);
  hooks.fields.give(parts.fields || [], identity);
  return true;
}

/** Hide the live grid's NPC figures now (their grid is no longer the live one; the renderer removes them when React catches up). */
export function hideLiveActors() { hooks.board?.hideActors?.(); }

const shift = { x: 0, y: 0 };
/** The running world-space offset, in tiles, for shaders pinned to the world (read each frame). */
export const fieldShift = () => shift;
export function addFieldShift(dx, dy) { shift.x += dx; shift.y += dy; }
export function resetFieldShift() { shift.x = 0; shift.y = 0; }

/** Add ground sprites to `container` grouped by texture, so the batcher draws the layer in a few calls (tiles never overlap). */
export function addGrouped(container, sprites) {
  const byTexture = new Map();
  for (const sprite of sprites) {
    const group = byTexture.get(sprite.texture);
    if (group) group.push(sprite); else byTexture.set(sprite.texture, [sprite]);
  }
  for (const group of byTexture.values()) for (const sprite of group) container.addChild(sprite);
}

/** Take `objs` out of `layer` in one pass (removing them one by one is quadratic on a 2,500-child layer). */
export function removeMany(layer, objs) {
  if (!layer || !objs?.length) return;
  const drop = new Set(objs);
  const keep = layer.children.filter((c) => !drop.has(c));
  layer.removeChildren();
  for (const c of keep) layer.addChild(c);
}

// dev console: __liveDisplay.takeLive() then .giveLive(parts, {}) must leave the board exactly as it was
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') window.__liveDisplay = { takeLive, giveLive, canHandOver, fieldShift };
