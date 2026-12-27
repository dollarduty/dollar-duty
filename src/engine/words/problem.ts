import type { Problem } from '../budget/session';

/** A store's refusal (engine/sync StoreFailure), told by its shape: words may not import the sync layer. */
const STORE_KINDS = new Set(['signed-out', 'conflict', 'no-space', 'transport']);
function isStoreFailure(
  e: unknown,
): e is { kind: 'signed-out' | 'conflict' | 'no-space' | 'transport'; detail: string } {
  return (
    e instanceof Error &&
    STORE_KINDS.has((e as { kind?: unknown }).kind as string) &&
    typeof (e as { detail?: unknown }).detail === 'string'
  );
}

const NOT_SAVED_WORDS = 'Not saved: this device could not keep the change. Free some space and try again.';
const CONFLICT_WORDS = 'Dropbox refused the request. Try again.';
const SOMETHING_WRONG = 'Something went wrong. Try again.';

/** What the person reads for a problem the budget reports. The budget gives the fact; the words are here. */
export function problemWords(p: Problem | null): string {
  if (!p) return '';
  switch (p.kind) {
    case 'offline':
      return 'Offline. Saved on this device; will sync when you are back online.';
    case 'still-waiting':
      return 'Some changes are still waiting to upload. The next sync sends them.';
    case 'other-tab':
      return 'Waiting for another Dollar Duty tab to finish syncing. Your changes are saved.';
    case 'not-saved':
      return NOT_SAVED_WORDS;
    case 'signed-out':
      return 'Dropbox signed this device out. Sign in again; your changes are saved on this device.';
    case 'conflict':
      return `Dropbox refused the upload: the file is already there (${p.detail}). Your changes are saved on this device.`;
    case 'no-space':
      return 'Your Dropbox is full. Free some space there; your changes are saved on this device.';
    case 'transport':
      return 'The connection to Dropbox dropped. Your changes are saved; the next sync tries again.';
    case 'choose-device':
      return 'Is this device already one of the budget’s devices? Choose before it syncs, so it does not take another of the 26 device slots.';
    case 'no-budget':
      return 'There are no YNAB4 budgets in the YNAB folder of this Dropbox.';
    case 'unreadable':
    case 'unsupported-browser':
    case 'failed':
      return p.reason;
  }
}

/** The problems the next sync deals with on its own (or, offline, coming back online): nothing for the person to do. */
const PASSING = new Set<Problem['kind']>(['offline', 'transport', 'still-waiting', 'other-tab']);

/** Whether a problem asks something of the person (sign in, free space, try again) rather than passing on its own. */
export const needsYou = (p: Problem): boolean => !PASSING.has(p.kind);

/** A word or two for a problem, where the whole sentence does not fit (the desktop's mark beside Sync). */
export function problemShort(p: Problem): string {
  switch (p.kind) {
    case 'offline':
      return 'Offline';
    case 'transport':
      return 'Connection dropped';
    case 'other-tab':
      return 'Another tab syncing';
    case 'still-waiting':
      return 'Changes waiting';
    case 'signed-out':
      return 'Signed out';
    case 'no-space':
      return 'Dropbox full';
    case 'not-saved':
      return 'Not saved';
    case 'conflict':
      return 'Upload refused';
    case 'choose-device':
      return 'Choose a device';
    case 'no-budget':
      return 'No budget';
    case 'unreadable':
      return 'Can’t read budget';
    case 'unsupported-browser':
      return 'Update browser';
    case 'failed':
      return 'Sync failed';
  }
}

/** What the first read of a budget says when it stopped: offline has its own words, other problems use problemWords. */
export function firstOpenWords(p: Problem | null): string {
  if (!p) return '';
  return p.kind === 'offline' ? 'Can’t reach Dropbox. Your budget will open when you’re back online.' : problemWords(p);
}

/** What a listing of the YNAB folder says when it could not be read; '' when there is no problem. */
export function listingWords(p: Problem | null): string {
  if (!p) return '';
  return p.kind === 'offline' ? 'You’re offline. Connect to the internet and try again.' : problemWords(p);
}

const PROBLEM_KINDS = new Set<Problem['kind']>([
  'offline',
  'still-waiting',
  'other-tab',
  'not-saved',
  'signed-out',
  'conflict',
  'no-space',
  'transport',
  'choose-device',
  'no-budget',
  'unreadable',
  'unsupported-browser',
  'failed',
]);

const isProblem = (e: unknown): e is Problem =>
  typeof e === 'object' && e !== null && 'kind' in e && PROBLEM_KINDS.has((e as Problem).kind);

const storageFull = (name: string, message: string) =>
  name === 'QuotaExceededError' ||
  name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
  /quota/i.test(message) ||
  /storage.*full|out of space/i.test(message);

/** A caught message as plain words: technical or store text is turned into a sentence, never shown raw. */
function plainMessage(message: string): string {
  const m = message.trim();
  if (!m) return SOMETHING_WRONG;
  if (storageFull('', m)) return NOT_SAVED_WORDS;
  if (m.startsWith('signed-out:')) return problemWords({ kind: 'signed-out', detail: m.slice('signed-out:'.length) });
  if (m.startsWith('no-space:')) return problemWords({ kind: 'no-space', detail: m.slice('no-space:'.length) });
  if (m.startsWith('transport:')) return problemWords({ kind: 'transport', detail: m.slice('transport:'.length) });
  if (m.startsWith('conflict:')) return CONFLICT_WORDS;
  if (/^Dropbox refused the request\b/i.test(m)) return CONFLICT_WORDS;
  if (/^Dropbox didn[’']t respond\b/i.test(m)) return 'Dropbox didn’t respond. Try again in a moment.';
  if (/^Couldn[’']t sync\b/i.test(m)) return 'Couldn’t sync. Try again.';
  if (
    /\[object Object\]|\b(?:SyntaxError|TypeError|ReferenceError|RangeError|DOMException|SecurityError|QuotaExceededError)\b/.test(
      m,
    )
  )
    return SOMETHING_WRONG;
  return m;
}

function problemSentence(p: Problem): string {
  switch (p.kind) {
    case 'not-saved':
      return NOT_SAVED_WORDS;
    case 'conflict':
      return 'Dropbox refused the upload: the file is already there. Your changes are saved on this device.';
    case 'failed':
    case 'unreadable':
      return plainMessage(p.reason);
    default:
      return problemWords(p);
  }
}

/**
 * A plain sentence for a problem object or an exception a screen caught: the same words the toast uses, with the
 * store's or browser's own text left out. Never turns an object into "[object Object]".
 */
export function failureWords(e: unknown): string {
  if (e === null || e === undefined) return '';
  if (isProblem(e)) return problemSentence(e);
  if (typeof e === 'object' && 'saved' in e && (e as { saved?: unknown }).saved === false && 'problem' in e)
    return failureWords((e as { problem: unknown }).problem);
  if (isStoreFailure(e))
    return e.kind === 'conflict' ? CONFLICT_WORDS : problemWords({ kind: e.kind, detail: e.detail });
  if (typeof e === 'string') return plainMessage(e);
  if (typeof e === 'object') {
    const name = typeof (e as { name?: unknown }).name === 'string' ? (e as { name: string }).name : '';
    const message = typeof (e as { message?: unknown }).message === 'string' ? (e as { message: string }).message : '';
    if (storageFull(name, message)) return NOT_SAVED_WORDS;
    if (name === 'SecurityError' || name === 'NotAllowedError' || name === 'InvalidStateError') return SOMETHING_WRONG;
    if (message) return plainMessage(message);
  }
  return SOMETHING_WRONG;
}
