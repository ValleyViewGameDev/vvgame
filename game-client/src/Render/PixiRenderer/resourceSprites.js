/**
 * resourceSprites: how ONE placed resource becomes a display object on the board. Shared by the
 * live grid (PixiRenderer's resource effect) and the grids drawn around it (PixiRendererWorldRing),
 * so a neighbour's tree is the very sprite the grid shows once the player walks into it.
 *
 * Two steps, as the renderer always did:
 *   loadResourceArt  (async) picks the art for a resource: a joined wall piece, its own file (with
 *                    artVariants and artSpan), or its emoji;
 *   buildResourceSprite (sync) sizes and places it on its footprint, in tile px from the grid's own
 *                    origin, and says which row it sorts at.
 * The loaders live in PixiRenderer.js (their caches die with the Application) and are passed in.
 */
import { Sprite, Text } from 'pixi.js-legacy';
import { footprintOf, isMultiTile } from '../../Utils/footprint';
import { pickArtFile } from '../../Utils/artVariants';
import { boardArtScale } from './boardArt';
import { wallMask, wallTexture, wallSpan } from './PixiRendererWalls';
import { loadAtlas, isAtlasLoaded } from './AtlasTextures';

/**
 * The art for `resource`. `ctx`: { wallIndex (PixiRendererWalls.indexWalls of the grid's resources),
 * masterResources, loadSVGTexture, loadEmojiTexture, getResourceFilename }.
 * Returns { resource, texture, emojiTexture, wallSpan?, isWall?, floor? }.
 */
export async function loadResourceArt(resource, ctx) {
  const { wallIndex, masterResources, loadSVGTexture, loadEmojiTexture, getResourceFilename } = ctx;
  const wallSet = wallIndex.get(`${resource.x},${resource.y}`);
  if (wallSet && !isMultiTile(resource)) {
    // The wall pieces live in the atlas and are read synchronously (peekAtlasTexture), so
    // wait for the sheets first, as every other resource does through getAtlasTexture.
    // Without this a wall drawn while the atlas was still downloading (a slow phone, a
    // cold cache) fell back to its plain single-tile file and stayed so until the grid's
    // resources next changed: unjoined fence posts, the stone wall's fallback art.
    if (!isAtlasLoaded()) await loadAtlas();
    const composed = wallTexture(wallSet, wallMask(wallIndex, wallSet, resource.x, resource.y));
    if (composed) return { resource, texture: composed, emojiTexture: null, wallSpan: wallSpan(wallSet), isWall: true };
  }
  const master = masterResources?.find((m) => m.type === resource.type);
  // artVariants (resource row): a weighted, per-cell pick among cosmetic alternatives (Utils/artVariants.js)
  const filename = master ? pickArtFile(master, resource.x, resource.y) : getResourceFilename(resource.type, masterResources);
  const texture = filename ? await loadSVGTexture(filename) : null;
  // artSpan (resource row): the square art covers artSpan x artSpan tiles with the footprint
  // at its bottom-centre, so a roof can rise above a building's footprint (the walls work the same way)
  // any artSpan other than the footprint counts, smaller ones too (a prop drawn at 0.85 of its tile)
  const span = Number(master?.artSpan);
  // a passable deco lies FLAT on the ground (a rug, the Wildflower Patch): it sorts under everything
  // that stands on any of its rows, not at its bottom row like a thing that stands up
  const floor = master?.category === 'deco' && master?.passable === true;
  if (texture) return { resource, texture, emojiTexture: null, floor, wallSpan: span > 0 && span !== footprintOf(resource).w ? span : undefined };
  const emojiTexture = resource.symbol ? await loadEmojiTexture(resource.symbol) : null;
  return { resource, texture: null, emojiTexture };
}

/**
 * The display object for a loaded resource, placed in tile px from its grid's origin, or null when
 * it has nothing to show. Returns { obj, sortRow }: `sortRow` is its row in the y-sort.
 */
export function buildResourceSprite(loaded, TILE_SIZE, emojiSpriteScale = 1) {
  const { resource, texture, emojiTexture, wallSpan: span, isWall, floor } = loaded;
  const { w: fw, h: fh } = footprintOf(resource); // size, or sizeX x sizeY (Utils/footprint.js)
  const tileSpan = Math.max(fw, fh);
  const size = TILE_SIZE * fw; // the art box is the footprint: fw wide, fh tall
  const sizeH = TILE_SIZE * fh;

  // Position calculation (a footprint grows UPWARD from its anchor)
  const x = resource.x * TILE_SIZE;
  const visualY = (resource.y - fh + 1) * TILE_SIZE;
  // the y-sort row: the anchor (bottom) row; a floor piece goes under its TOP row, so a figure on
  // any tile of a 2 x 4 rug draws over it, and so does one stepping onto it from the north (an
  // actor's zIndex is its row + 0.5, so the row above the rug is top - 0.5)
  const sortRow = floor ? resource.y - fh + 1 - 0.75 : resource.y;

  // Art taller than its footprint (a composed wall from PixiRendererWalls, a building or a
  // statue with artSpan): a span x span square of tiles whose bottom rows and middle columns
  // are the footprint; the rest is headroom
  if (span && span !== fw && texture && texture.valid !== false) {
    const sprite = new Sprite(texture);
    sprite.width = TILE_SIZE * span;
    sprite.height = TILE_SIZE * span;
    sprite.x = (resource.x - (span - fw) / 2) * TILE_SIZE; // centred on the footprint's width
    sprite.y = (resource.y - (span - 1)) * TILE_SIZE;
    // taps on the part above the footprint hit this art, not the tile behind it (artHitTest.js)
    if (!isWall && resource.action !== 'wall') sprite.__artHit = resource;
    return { obj: sprite, sortRow };
  }

  // Use SVG texture if available
  if (texture && texture.valid !== false) {
    const sprite = new Sprite(texture);
    const artScale = fw === 1 && fh === 1 ? boardArtScale(resource) : 1;
    if (artScale !== 1) {
      // Painted doobers (docs/art/doobers.md): oversized pickups drawn at DOOBER_TILE_SCALE of
      // a tile, centred on it, so a pickup reads bigger than a prop of the same footprint; a
      // row's own `artScale` (the Gem's 0.5) draws it that many tiles wide, centred, instead
      sprite.anchor.set(0.5, 0.5);
      sprite.width = TILE_SIZE * artScale;
      sprite.height = TILE_SIZE * artScale;
      sprite.x = x + size / 2;
      sprite.y = visualY + size / 2;
    } else {
      // Scale sprite to the footprint (fw x fh tiles; a rectangular row's art is cut to that aspect)
      sprite.width = size;
      sprite.height = sizeH;
      sprite.x = x;
      sprite.y = visualY;
    }
    return { obj: sprite, sortRow };
  }

  // Emoji fallback
  if (!resource.symbol) return null;

  // Calculate font size based on resource size (matching RenderResourcesCanvas logic)
  let fontSize;
  if (tileSpan > 1) {
    // Scale emoji font size more aggressively for larger multi-tile resources
    const baseScale = tileSpan <= 2 ? 0.8 : (tileSpan === 3 ? 1.0 : 1.2);
    fontSize = TILE_SIZE * baseScale * tileSpan;
  } else {
    fontSize = resource.action === 'wall'
      ? TILE_SIZE * 1.1  // Single-tile walls
      : TILE_SIZE * 0.7; // Other single-tile resources
  }

  if (emojiTexture && emojiTexture.valid !== false) {
    // Atlas emoji (same art on every platform, batches with the other sprites)
    const sprite = new Sprite(emojiTexture);
    sprite.anchor.set(0.5, 0.5);
    sprite.width = fontSize * emojiSpriteScale;
    sprite.height = fontSize * emojiSpriteScale;
    sprite.x = x + size / 2;
    sprite.y = visualY + size / 2;
    return { obj: sprite, sortRow: resource.y };
  }

  const text = new Text(resource.symbol, { fontSize, fontFamily: 'sans-serif' });
  text.resolution = 2; // High resolution for crisp rendering
  text.anchor.set(0.5, 0.5);
  text.x = x + size / 2;
  text.y = visualY + size / 2;
  return { obj: text, sortRow: resource.y };
}
