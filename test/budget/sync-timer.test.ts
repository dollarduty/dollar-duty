// Each budget's sync, timed: a change starts its budget's sync after a short delay, so changes made together go up
// together; a sync asked for while one is running joins it; and one budget's timing does not touch another's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSyncTimer } from '../../src/engine/budget/session/sync-timer';

const DELAY = 1000;

describe('the timing of each budget’s sync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs a sync once, the delay after the last schedule', () => {
    const run = vi.fn(async () => undefined);
    const timer = createSyncTimer({ delay: DELAY, run });
    timer.schedule('/A');
    vi.advanceTimersByTime(600);
    timer.schedule('/A');
    vi.advanceTimersByTime(DELAY - 100);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('/A');
  });

  it('runs at once when asked, and cancels a pending schedule', () => {
    const run = vi.fn(async () => undefined);
    const timer = createSyncTimer({ delay: DELAY, run });
    timer.schedule('/A');
    void timer.now('/A');
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(DELAY * 2);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a sync asked for while one is running returns the same run and does not start another', () => {
    let finish: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const timer = createSyncTimer({ delay: DELAY, run });
    const first = timer.now('/A');
    const second = timer.now('/A');
    expect(second).toBe(first);
    expect(run).toHaveBeenCalledTimes(1);
    finish();
  });

  it('is running from the start until the run settles, including when it fails', async () => {
    const timer = createSyncTimer({ delay: DELAY, run: async () => Promise.reject(new Error('offline')) });
    const done = timer.now('/A');
    expect(timer.isRunning('/A')).toBe(true);
    await expect(done).rejects.toThrow('offline');
    expect(timer.isRunning('/A')).toBe(false);
  });

  it('cancelAll stops every pending schedule', () => {
    const run = vi.fn(async () => undefined);
    const timer = createSyncTimer({ delay: DELAY, run });
    timer.schedule('/A');
    timer.schedule('/B');
    timer.cancelAll();
    vi.advanceTimersByTime(DELAY * 2);
    expect(run).not.toHaveBeenCalled();
  });

  it('times two budgets independently', () => {
    const run = vi.fn(async () => undefined);
    const timer = createSyncTimer({ delay: DELAY, run });
    timer.schedule('/A');
    vi.advanceTimersByTime(500);
    timer.schedule('/B');
    vi.advanceTimersByTime(500);
    expect(run.mock.calls).toEqual([['/A']]);
    vi.advanceTimersByTime(500);
    expect(run.mock.calls).toEqual([['/A'], ['/B']]);
  });
});
