/**
 * LocationChangeManager: a single mutex around grid changes.
 *
 * changePlayerLocation acquires it before touching any store and releases it
 * on every exit path (success, refusal, exception, and when a no-fade
 * crossing's deferred `enter-grid` commit settles). While held, any further
 * grid change is refused and the player stays on their tile.
 *
 * It cannot stay held for ever (owner 2026-12-05: Oberon stood at a grid edge with "Location change
 * in progress" on every step, until a refresh). A hold older than STALE_MS has lost its way (a request
 * that never answered, a step that threw before the release): the next change takes the lock over, and
 * says in the console what held it and at which step. `tryAcquire` returns a token; `release(token)`
 * only frees the hold that token took, so a holder that was taken over and finishes late cannot free
 * its successor's lock. `setPhase(token, text)` names the step, for that console line.
 */
export const STALE_MS = 20000;

class LocationChangeManager {
  constructor() {
    this.held = false;
    this.token = 0;
    this.since = 0;
    this.label = '';
    this.phase = '';
    this.counter = 0;
  }

  heldForMs() {
    return this.held ? Date.now() - this.since : 0;
  }

  /** A change is in flight (and has not outstayed STALE_MS: a stale hold no longer blocks anything). */
  isInProgress() {
    return this.held && this.heldForMs() <= STALE_MS;
  }

  describe() {
    return `${this.label || 'a grid change'}${this.phase ? `, ${this.phase}` : ''}, ${(this.heldForMs() / 1000).toFixed(1)} s`;
  }

  /**
   * Take the lock. Returns a token (truthy), or false (without blocking) when a change is already in
   * flight. `label` says what the change is, for the console.
   */
  tryAcquire(label = '') {
    if (this.held) {
      if (this.heldForMs() <= STALE_MS) {
        console.log(`🚫 Location change blocked - operation already in progress (${this.describe()})`);
        return false;
      }
      console.warn(`⚠️ Location change lock was never released (${this.describe()}): taking it over`);
    }
    this.held = true;
    this.token = ++this.counter;
    this.since = Date.now();
    this.label = label;
    this.phase = '';
    return this.token;
  }

  /** Name the step the holder is at (shown when another change is blocked or takes the lock over). */
  setPhase(token, phase) {
    if (this.held && token === this.token) this.phase = phase;
  }

  /** Free the lock. With a token: only if that token still holds it. Without: whoever holds it. */
  release(token) {
    if (token !== undefined && token !== this.token) return;
    this.held = false;
    this.phase = '';
  }
}

const locationChangeManager = new LocationChangeManager();

export default locationChangeManager;
