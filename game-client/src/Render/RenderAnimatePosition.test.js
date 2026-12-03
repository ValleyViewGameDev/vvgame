/**
 * The step that crosses into the next grid without a fade (the seamless world). The world's origin
 * is the live grid's corner, so every position jumps a grid at a crossing; the avatar must be seen
 * to carry on from where it was, never from a position left over in the old grid's numbers.
 */
import { animateRemotePC, animateAcrossGrids, getVisualPosition } from './RenderAnimatePosition';

jest.mock('../PlayerMovement', () => ({ renderPositions: {} }));

describe('animateAcrossGrids', () => {
  let frames;
  let now;
  const runFrame = (ms) => { now += ms; const due = frames; frames = []; due.forEach((cb) => cb(now)); };

  beforeEach(() => {
    jest.useFakeTimers();
    frames = [];
    now = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    global.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  });
  afterEach(() => {
    while (frames.length) runFrame(200); // let any step land
    jest.runOnlyPendingTimers();         // and its entry go
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('the fault: a plain step started over a leftover begins from the old grid\'s numbers', () => {
    animateRemotePC('p', { x: 39, y: 1 }, { x: 39, y: 0 }, 45);
    runFrame(16); runFrame(90); // the step to the edge tile lands; its entry lingers a frame
    expect(getVisualPosition('p')).toEqual({ x: 39, y: 0 });
    // one grid north: the tile left is (39, 64) in the next grid's numbers, the arrival tile (39, 63)
    animateRemotePC('p', { x: 39, y: 64 }, { x: 39, y: 63 }, 45);
    expect(getVisualPosition('p')).toEqual({ x: 39, y: 0 }); // 63 tiles from where the avatar is seen
  });

  test('a crossing step starts from the leftover, moved into the next grid\'s numbers', () => {
    animateRemotePC('p', { x: 39, y: 1 }, { x: 39, y: 0 }, 45);
    runFrame(16); runFrame(90);
    const from = animateAcrossGrids('p', { x: 39, y: 0 }, { x: 0, y: 64 }, { x: 39, y: 63 }, 45);
    expect(from).toEqual({ x: 39, y: 64 });
    expect(getVisualPosition('p')).toEqual({ x: 39, y: 64 });
    jest.advanceTimersByTime(20); // the landed step's clean-up fires: it must not take the new step's entry
    expect(getVisualPosition('p')).toEqual({ x: 39, y: 64 });
    runFrame(45);
    expect(getVisualPosition('p').y).toBeCloseTo(63.5, 5);
    runFrame(45);
    expect(getVisualPosition('p')).toEqual({ x: 39, y: 63 });
  });

  test('a step still in flight is carried over mid-stride and stops writing', () => {
    animateRemotePC('p', { x: 10, y: 5 }, { x: 11, y: 5 }, 45);
    runFrame(0); runFrame(45); // half way: (10.5, 5)
    expect(getVisualPosition('p').x).toBeCloseTo(10.5, 5);
    // one grid east: x - 64
    animateAcrossGrids('p', { x: 11, y: 5 }, { x: -64, y: 0 }, { x: 0, y: 5 }, 45);
    expect(getVisualPosition('p').x).toBeCloseTo(-53.5, 5);
    runFrame(0); // the old step's frame runs too: superseded, it writes nothing
    expect(getVisualPosition('p').x).toBeCloseTo(-53.5, 5);
  });

  test('nothing animating: from the tile left', () => {
    const from = animateAcrossGrids('q', { x: 0, y: 20 }, { x: 64, y: 0 }, { x: 63, y: 20 }, 45);
    expect(from).toEqual({ x: 64, y: 20 });
  });

  test('nowhere to start from: no step, no entry', () => {
    expect(animateAcrossGrids('r', null, { x: 0, y: 64 }, { x: 1, y: 63 }, 45)).toBeNull();
    expect(getVisualPosition('r')).toBeNull();
  });
});
