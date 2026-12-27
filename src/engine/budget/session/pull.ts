// When the open budget syncs without a change here to start it, so what the phone or YNAB 4 did comes in while the
// window stays open. A sync with nothing to send only reads the folder: it writes a device file only when it took in
// something new, and a full file only when the budget moved on (sync/exchange.ts, sync/snapshot.ts), as desktop does.

/** Coming back to the window syncs once the last sync began at least this long ago: focus comes and goes often. */
export const PULL_ON_RETURN_MS = 30_000;
/** While the window is in sight, a sync every this long, so a budget left open on a second screen keeps up. */
export const PULL_EVERY_MS = 5 * 60_000;

/** Why the page woke: the network came back, the window came to the front, or a minute passed with it in sight. */
export type Wake = 'online' | 'visible' | 'tick';

export interface WakeInput {
  reason: Wake;
  online: boolean;
  /** Changes made here not yet in Dropbox. */
  waiting: number;
  /** When the last sync of the budget began, or null before its first. */
  lastTried: number | null;
  now: number;
}

/** Whether a wake syncs the open budget now. */
export function wakeSyncs(w: WakeInput): boolean {
  if (w.reason === 'online') return true;
  // Offline, a sync only says so: the window coming back with something waiting shows it, as before; a tick says nothing new.
  if (!w.online) return w.reason === 'visible' && w.waiting > 0;
  if (w.waiting > 0 || w.lastTried === null) return true;
  // A clock set back is no reason to wait.
  const since = w.now - w.lastTried;
  return since < 0 || since >= (w.reason === 'visible' ? PULL_ON_RETURN_MS : PULL_EVERY_MS);
}
