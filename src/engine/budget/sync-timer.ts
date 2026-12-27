// When each budget's sync runs. A change starts its budget's sync after a short delay, so changes made together go up
// together; a sync asked for while one is running joins it; and one budget's timing does not touch another's.

/** The timing of each budget's sync: `run` is the sync itself, `delay` how long after a change it starts. */
export function createSyncTimer(deps: { delay: number; run: (at: string) => Promise<void> }) {
  /** One scheduled sync per budget: a change in one budget does not cancel another's. */
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const running = new Map<string, Promise<void>>();

  /** Runs `at`'s sync now, cancelling its scheduled one; a call while it runs joins it. */
  const now = (at: string): Promise<void> => {
    clearTimeout(timers.get(at));
    timers.delete(at);
    let run = running.get(at);
    if (!run) {
      run = deps.run(at).finally(() => running.delete(at));
      running.set(at, run);
    }
    return run;
  };

  return {
    /** Runs `at`'s sync after the delay, counted from the last call; a call while it is scheduled moves it on. */
    schedule(at: string) {
      clearTimeout(timers.get(at));
      timers.set(
        at,
        setTimeout(() => {
          timers.delete(at);
          void now(at);
        }, deps.delay),
      );
    },
    now,
    /** Whether `at`'s sync is running now: from when it starts until it settles, failed or not. */
    isRunning: (at: string) => running.has(at),
    /** Stops every scheduled sync; the ones running go on. */
    cancelAll() {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
}
