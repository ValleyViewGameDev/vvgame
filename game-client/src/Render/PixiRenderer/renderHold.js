/**
 * renderHold: keep the board's last frame on screen while several things change at once.
 *
 * A seamless grid crossing (World/WorldRing, changePlayerLocation) swaps the live grid's ground,
 * resources and NPCs, moves the player sixty-odd tiles in grid terms and re-places the ring around
 * it. Those land over several async steps; drawn as they landed, a frame would show the new ground
 * under the old player. So the crossing stops the Pixi ticker (no update, no draw: the canvas keeps
 * its last picture), makes every change, and starts it again. Typically a few frames.
 *
 * `hold()` always ends: `release()` or, failing that, after MAX_MS.
 */
const MAX_MS = 1500;
let app = null;
let timer = null;
let held = false;

export function setHoldApp(application) {
  if (held) release();
  app = application || null;
}

export function hold() {
  if (!app?.ticker || held || document.hidden) return false; // a hidden tab's ticker is already stopped, and stays so
  held = true;
  app.ticker.stop();
  timer = setTimeout(release, MAX_MS);
  return true;
}

export function release() {
  clearTimeout(timer); timer = null;
  if (!held) return;
  held = false;
  try { if (app?.ticker && !document.hidden) app.ticker.start(); } catch (e) { /* the app was destroyed meanwhile */ }
}

export const isHeld = () => held;
