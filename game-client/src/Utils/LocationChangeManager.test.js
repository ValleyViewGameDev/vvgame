/**
 * The grid-change lock: one change at a time, and never held for ever (a hold that outstays
 * STALE_MS is taken over, and its late release cannot free the successor's hold).
 */
import locationChangeManager, { STALE_MS } from './LocationChangeManager';

describe('LocationChangeManager', () => {
  let now;
  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    locationChangeManager.release();
  });
  afterEach(() => jest.restoreAllMocks());

  test('one change at a time: the second is refused until the first releases', () => {
    const first = locationChangeManager.tryAcquire('to coord 1');
    expect(first).toBeTruthy();
    expect(locationChangeManager.isInProgress()).toBe(true);
    expect(locationChangeManager.tryAcquire('to coord 2')).toBe(false);
    locationChangeManager.release(first);
    expect(locationChangeManager.isInProgress()).toBe(false);
    expect(locationChangeManager.tryAcquire('to coord 2')).toBeTruthy();
  });

  test('a blocked change is told what holds the lock and at which step', () => {
    const first = locationChangeManager.tryAcquire('to coord 1012551, seamless');
    locationChangeManager.setPhase(first, 'arrived, waiting for the server to confirm (enter-grid)');
    now += 3500;
    locationChangeManager.tryAcquire('to coord 9');
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('to coord 1012551, seamless, arrived, waiting for the server to confirm (enter-grid), 3.5 s'));
  });

  test('a hold that never releases stops blocking after STALE_MS and is taken over', () => {
    const lost = locationChangeManager.tryAcquire('to coord 1');
    now += STALE_MS + 1;
    expect(locationChangeManager.isInProgress()).toBe(false); // a seamless step no longer waits on it
    const next = locationChangeManager.tryAcquire('to coord 2');
    expect(next).toBeTruthy();
    expect(next).not.toBe(lost);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('never released'));
    expect(locationChangeManager.isInProgress()).toBe(true);
  });

  test('the taken-over holder finishing late does not free its successor', () => {
    const lost = locationChangeManager.tryAcquire('to coord 1');
    now += STALE_MS + 1;
    const next = locationChangeManager.tryAcquire('to coord 2');
    locationChangeManager.release(lost);
    expect(locationChangeManager.isInProgress()).toBe(true);
    locationChangeManager.setPhase(lost, 'late');
    expect(locationChangeManager.describe()).not.toContain('late');
    locationChangeManager.release(next);
    expect(locationChangeManager.isInProgress()).toBe(false);
  });
});
