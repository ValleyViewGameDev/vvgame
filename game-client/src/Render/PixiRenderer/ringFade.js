/**
 * ringFade: the drawn world fades out at its edge instead of stopping in a straight line (owner
 * 2026-12-05: "I never see a hard edge at the edge of the world"; docs/seamless-world.md).
 *
 * Beyond the grids that are drawn there is only the board's green (the canvas is clear: the page's
 * background shows through). So a side of a ring grid that faces nothing drawn gets a band of that
 * same green laid over it: clear on the inside, solid at the edge, and solid for a little way past
 * the edge too, over tall art (trees, towers) that reaches beyond its tile. Ground, water, resources
 * and NPCs all fade with it, since the band sits over all of them.
 *
 * WHICH sides fade is World/WorldRing.fadeSides (a valley's, never a town's, never the grid the player
 * is in). This module only makes the bands; PixiRendererWorldRing puts them in each ring grid's display.
 */
import { Container, Sprite, Texture } from 'pixi.js-legacy';

export const FADE_TILES = 10;  // how far into the grid the fade reaches
export const FADE_OVER = 6;    // how far past the edge the green is laid solid
const STEPS = 12;              // stops along the fade (an S-curve: no visible start or end to it)
const LONG = 256, SHORT = 2;   // px of the band's texture, along the fade and across it

const FALLBACK = { r: 14, g: 106, b: 12 }; // --settlement-gridline-color (the theme's dark green), should the page not say

/**
 * The colour behind the canvas: the nearest ancestor of `view` that paints a background. { r, g, b }.
 */
export function backdropRgb(view) {
  try {
    for (let el = view?.parentElement; el; el = el.parentElement) {
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(getComputedStyle(el).backgroundColor || '');
      if (m && (m[4] === undefined || Number(m[4]) > 0)) return { r: Math.round(m[1]), g: Math.round(m[2]), b: Math.round(m[3]) };
    }
  } catch (e) { /* no DOM (tests): the theme's own colour */ }
  return FALLBACK;
}

const textures = new Map(); // `${side}-${r},${g},${b}` -> Texture (four a colour, tiny, kept)

/** The band for one side: solid at the grid's edge and beyond, clear toward the inside. */
function bandTexture(side, { r, g, b }) {
  const key = `${side}-${r},${g},${b}`;
  const kept = textures.get(key);
  if (kept && kept.valid !== false && kept.baseTexture?.valid !== false) return kept;
  const across = side === 'N' || side === 'S'; // the fade runs down the canvas
  const canvas = document.createElement('canvas');
  canvas.width = across ? SHORT : LONG; canvas.height = across ? LONG : SHORT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;
  const gradient = across ? ctx.createLinearGradient(0, 0, 0, LONG) : ctx.createLinearGradient(0, 0, LONG, 0);
  const solid = FADE_OVER / (FADE_OVER + FADE_TILES);        // the part past the edge
  const flip = side === 'S' || side === 'E';                 // N and W are solid at the start of the canvas
  const stop = (at, alpha) => gradient.addColorStop(flip ? 1 - at : at, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`);
  stop(0, 1); stop(solid, 1);
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS;                                     // 0 at the edge, 1 where the fade ends
    stop(solid + (1 - solid) * t, 1 - t * t * (3 - 2 * t));  // smoothstep, turned over
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const texture = Texture.from(canvas);
  textures.set(key, texture);
  return texture;
}

/**
 * The bands for `sides` ('N' | 'E' | 'S' | 'W') of a grid of `gridTiles` x `gridTiles` tiles of `T` px,
 * in the grid's own coordinates (its top-left tile at 0, 0). One Container; the caller owns it
 * (destroy it with `{ children: true }`: the textures are shared and stay).
 */
export function buildFade(sides, T, rgb, gridTiles = 64) {
  const box = new Container();
  const full = gridTiles * T, depth = (FADE_TILES + FADE_OVER) * T, over = FADE_OVER * T, inside = FADE_TILES * T;
  for (const side of sides || []) {
    const sprite = new Sprite(bandTexture(side, rgb));
    if (side === 'N') { sprite.position.set(0, -over); sprite.width = full; sprite.height = depth; }
    else if (side === 'S') { sprite.position.set(0, full - inside); sprite.width = full; sprite.height = depth; }
    else if (side === 'W') { sprite.position.set(-over, 0); sprite.width = depth; sprite.height = full; }
    else if (side === 'E') { sprite.position.set(full - inside, 0); sprite.width = depth; sprite.height = full; }
    else { sprite.destroy(); continue; }
    box.addChild(sprite);
  }
  return box;
}

// dev console: look at a band on any board, e.g. the login scene:
//   const w = __pixiApp.stage.children.find((c) => c.name === 'world');
//   w.addChild(__ringFade.buildFade(['N', 'W'], 45, __ringFade.backdropRgb(__pixiApp.view)))
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') window.__ringFade = { buildFade, backdropRgb, FADE_TILES, FADE_OVER };
