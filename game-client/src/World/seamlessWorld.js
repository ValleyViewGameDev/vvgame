/**
 * seamlessWorld: the switch for the continuous world (docs/seamless-world.md): the grids around the
 * player's are drawn and walked into without a fade. ON for everyone unless a player turns it off
 * in Settings, where it is called "Render large world" (owner 2026-12-06; it was a developer
 * prototype, off by default, from 2026-12-02 until then).
 * It is kept on this device only (localStorage), never on the player: it changes how this browser
 * draws and crosses grids, nothing else, and a phone may want it off while a desktop has it on.
 * Stored: '0' = turned off here; anything else, or nothing, = on.
 */
const KEY = 'vv:seamlessWorld';
const listeners = new Set();

let on = true;
try { on = localStorage.getItem(KEY) !== '0'; } catch (e) { on = true; }

export const isSeamlessWorldOn = () => on;

export function setSeamlessWorldOn(value) {
  on = !!value;
  try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '0'); } catch (e) { /* private mode: this session only */ }
  listeners.forEach((cb) => { try { cb(on); } catch (e) { console.error(e); } });
}

/** Subscribe to the switch changing; returns the unsubscribe. */
export function onSeamlessWorldChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
