/**
 * The bands where the drawn world fades out (ringFade.js): where each one lies on its grid.
 * (jsdom has no canvas and Pixi will not load without one, so Pixi is stood in for by the three things
 * the module uses; the bands here carry an empty texture. Their place and size are the test.)
 * Run: CI=true npx react-scripts test --watchAll=false ringFade
 */
import { buildFade, backdropRgb, FADE_TILES, FADE_OVER } from './ringFade';

jest.mock('pixi.js-legacy', () => {
  class Container { constructor() { this.children = []; } addChild(c) { this.children.push(c); } destroy() {} }
  class Sprite { constructor(texture) { this.texture = texture; this.x = 0; this.y = 0; this.position = { set: (x, y) => { this.x = x; this.y = y; } }; } destroy() {} }
  return { Container, Sprite, Texture: { EMPTY: {}, from: () => ({}) } };
});

const T = 40, GRID = 64, FULL = GRID * T;
const rect = (s) => ({ x: s.x, y: s.y, w: s.width, h: s.height });

test('each band lies over its own side: the fade inside the edge, the solid green past it', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {}); // jsdom: "getContext not implemented"
  const box = buildFade(['N', 'E', 'S', 'W'], T, { r: 1, g: 2, b: 3 }, GRID);
  expect(box.children).toHaveLength(4);
  const [n, e, s, w] = box.children.map(rect);
  const depth = (FADE_TILES + FADE_OVER) * T;
  expect(n).toEqual({ x: 0, y: -FADE_OVER * T, w: FULL, h: depth });                 // from past the top edge to FADE_TILES rows in
  expect(s).toEqual({ x: 0, y: FULL - FADE_TILES * T, w: FULL, h: depth });          // from FADE_TILES rows up to past the bottom edge
  expect(w).toEqual({ x: -FADE_OVER * T, y: 0, w: depth, h: FULL });
  expect(e).toEqual({ x: FULL - FADE_TILES * T, y: 0, w: depth, h: FULL });
  box.destroy({ children: true });
});

test('only the sides asked for; none for none', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(buildFade(['S'], T, { r: 0, g: 0, b: 0 }).children).toHaveLength(1);
  expect(buildFade([], T, { r: 0, g: 0, b: 0 }).children).toHaveLength(0);
  expect(buildFade(['X'], T, { r: 0, g: 0, b: 0 }).children).toHaveLength(0);
});

test('the colour is the nearest painted background behind the canvas', () => {
  const outer = document.createElement('div'); outer.style.backgroundColor = 'rgb(14, 106, 12)';
  const inner = document.createElement('div');                       // paints nothing
  const view = document.createElement('canvas');
  outer.appendChild(inner); inner.appendChild(view); document.body.appendChild(outer);
  expect(backdropRgb(view)).toEqual({ r: 14, g: 106, b: 12 });
  inner.style.backgroundColor = 'rgba(200, 10, 10, 0)';              // clear: looked through
  expect(backdropRgb(view)).toEqual({ r: 14, g: 106, b: 12 });
  inner.style.backgroundColor = 'rgb(200, 10, 10)';
  expect(backdropRgb(view)).toEqual({ r: 200, g: 10, b: 10 });
  expect(backdropRgb(null)).toEqual({ r: 14, g: 106, b: 12 });       // no page: the theme's own
  outer.remove();
});
