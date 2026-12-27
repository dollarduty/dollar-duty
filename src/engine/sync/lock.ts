// One sync at a time across every tab of this origin (docs/sync/05-single-writer.md, L1–L6).
//
// Tabs share localStorage, so they share the device identity and the outbox. YNAB 4 assumes one
// writer per device; two tabs syncing at once reuse version stamps, and desktop can skip one tab's
// diff for good. The Web Locks API gives an exclusive lock per origin that the browser frees when the
// holder finishes, fails, navigates away or is closed. There is no timeout and no stealing: a frozen
// holder makes the others wait, and their changes wait safely in the outbox.

/** The part of `navigator.locks` used here. */
export interface LockManagerLike {
  request<T>(name: string, callback: (lock: unknown) => Promise<T>): Promise<T>;
  request<T>(name: string, options: { ifAvailable?: boolean }, callback: (lock: unknown) => Promise<T>): Promise<T>;
}

/** The upgrade advice shared by SyncUnsupportedError and the unsupported-browser page (adapters/browser/support.ts). */
export const UPGRADE_TEXT = 'Update to iOS 15.4 or later.';

export class SyncUnsupportedError extends Error {
  constructor() {
    super(
      `This browser can't sync safely: it has no Web Locks. ${UPGRADE_TEXT} Your entries are saved on this device.`,
    );
  }
}

export interface SyncLockOptions {
  /** Called once if another tab holds the lock and this sync has to wait for it. */
  onWaiting?: () => void;
  /** The platform's lock manager (the browser adapter passes `navigator.locks`); none means the browser has none. */
  locks?: LockManagerLike;
}

/**
 * A lock manager that grants every request at once, for an environment with one tab and nothing else to wait for (the
 * demo). It keeps the contract `withSyncLock` relies on: the callback runs and its result is returned, even with
 * `ifAvailable`.
 */
export function grantingLocks(): LockManagerLike {
  const request = (_name: string, options: unknown, callback?: unknown) =>
    (typeof options === 'function' ? options : (callback as (lock: unknown) => Promise<unknown>))({});
  return { request } as LockManagerLike;
}

const NOT_HELD = Symbol('not held');

/** Runs `sync` while holding the origin-wide lock `name`, waiting for another tab if need be. */
export async function withSyncLock<T>(name: string, sync: () => Promise<T>, options: SyncLockOptions = {}): Promise<T> {
  const { locks } = options;
  if (!locks) throw new SyncUnsupportedError();
  // Ask without queueing first, so the screen can say why nothing seems to happen.
  const now = await locks.request(name, { ifAvailable: true }, async (lock) =>
    lock ? { value: await sync() } : NOT_HELD,
  );
  if (now !== NOT_HELD) return now.value;
  options.onWaiting?.();
  return locks.request(name, () => sync());
}
