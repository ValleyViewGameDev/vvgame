/**
 * seamlessWorld: the developer switch for the continuous-world PROTOTYPE (owner 2026-12-02;
 * docs/seamless-world.md). Off by default; a developer turns it on in Settings (ProfilePanel). It is
 * kept on this device only (localStorage), never on the player: it changes how this browser draws
 * and crosses grids, nothing else.
 */
const KEY = 'vv:seamlessWorld';
const listeners = new Set();

let on = false;
try { on = localStorage.getItem(KEY) === '1'; } catch (e) { on = false; }

export const isSeamlessWorldOn = () => on;

export function setSeamlessWorldOn(value) {
  on = !!value;
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* private mode: this session only */ }
  listeners.forEach((cb) => { try { cb(on); } catch (e) { console.error(e); } });
}

/** Subscribe to the switch changing; returns the unsubscribe. */
export function onSeamlessWorldChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
