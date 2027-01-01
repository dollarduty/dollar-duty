// What a piece of feedback is, shared by the app that sends it and the Worker that stores it (worker/index.ts).
// It carries the person's words and what build and kind of device they were on, and a problem report also says where in
// the app it happened (Context): never a budget name, an amount, a payee or anything else from a budget. The app never
// fills those in, and the Worker keeps only these fields. The privacy page (privacy.html) lists them: keep it in step.

export type DeviceKind = 'iphone' | 'ipad' | 'android' | 'desktop';

export interface Feedback {
  text: string;
  version: string;
  commit: string;
  /** The build date, "yyyy-mm-dd". */
  built: string;
  device: DeviceKind;
  /** Opened from the Home Screen rather than in the browser. */
  homeScreen: boolean;
  /** A problem report's; plain feedback has none. */
  context?: Context;
}

export type ViewKind = 'phone' | 'desktop';

/** Where a problem happened, in the app's own fixed words (trail.ts). */
export interface Context {
  view: ViewKind;
  /** The page or tab: "budget". */
  screen: string;
  /** The window's size: "390x844". */
  window: string;
  /** Whose rules the open budget's numbers follow. */
  rules?: 'ynab4' | 'nynab';
  /** How the sync stood: "idle", "error-offline". */
  sync: string;
  /** An error's kind and up to eight places in the app's code, its own frames first. */
  error?: string;
  /** The error's own message, shortened and on one line; it may quote something that was on screen. */
  errorMessage?: string;
  /** The last screens and kinds of change, oldest first, each with how many seconds before the report. */
  recent: { what: string; ago: number }[];
}

/** How many of the last screens and changes a report carries. */
export const RECENT = 20;
/** How many places in the code an error carries. */
export const MAX_ERROR_FRAMES = 8;
/** How long an error's message may be. */
export const MAX_ERROR_MESSAGE = 300;

/** One of the app's own fixed words ("money-moved"), or null for anything that could be something else. */
export const readWord = (v: unknown): string | null =>
  typeof v === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 48 ? v : null;

const ERROR_CODE = new RegExp(
  `^[A-Za-z][A-Za-z0-9_]{0,39}( at [\\w.-]{1,80}:\\d{1,7}:\\d{1,7}){0,${MAX_ERROR_FRAMES}}$`,
);
/** An error's kind and up to MAX_ERROR_FRAMES places in the code, or null. */
export const readError = (v: unknown): string | null => (typeof v === 'string' && ERROR_CODE.test(v) ? v : null);
/** An error's message as the app sent it, or null when empty, too long or not one line. */
export const readErrorMessage = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_ERROR_MESSAGE && isOneLine(v) ? v : null;

function isOneLine(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

function readContext(v: unknown): Context | null {
  if (typeof v !== 'object' || v === null) return null;
  const c = v as Record<string, unknown>;
  const screen = readWord(c.screen);
  const sync = readWord(c.sync);
  const error = c.error === undefined ? undefined : readError(c.error);
  const errorMessage = c.errorMessage === undefined ? undefined : readErrorMessage(c.errorMessage);
  if (c.view !== 'phone' && c.view !== 'desktop') return null;
  if (c.rules !== undefined && c.rules !== 'ynab4' && c.rules !== 'nynab') return null;
  if (
    !screen ||
    !sync ||
    error === null ||
    errorMessage === null ||
    typeof c.window !== 'string' ||
    !/^\d{1,5}x\d{1,5}$/.test(c.window)
  )
    return null;
  if (!Array.isArray(c.recent) || c.recent.length > RECENT) return null;
  const recent: Context['recent'] = [];
  for (const r of c.recent as ({ what?: unknown; ago?: unknown } | null)[]) {
    const what = readWord(r?.what);
    if (!what || !Number.isInteger(r?.ago) || (r?.ago as number) < 0) return null;
    recent.push({ what, ago: r?.ago as number });
  }
  return {
    view: c.view,
    screen,
    window: c.window,
    ...(c.rules && { rules: c.rules }),
    sync,
    ...(error && { error }),
    ...(errorMessage && { errorMessage }),
    recent,
  };
}

export const FEEDBACK_PATH = '/feedback';
export const MAX_FEEDBACK_LENGTH = 4000;

const DEVICES: readonly DeviceKind[] = ['iphone', 'ipad', 'android', 'desktop'];
const short = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** The feedback in `body`, with only its known fields, or null when anything is missing, too long or of the wrong kind. */
export function readFeedback(body: unknown): Feedback | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  if (!short(b.text, MAX_FEEDBACK_LENGTH) || b.text.trim() === '') return null;
  if (!short(b.version, 40) || !short(b.commit, 40) || !short(b.built, 10)) return null;
  if (!DEVICES.includes(b.device as DeviceKind) || typeof b.homeScreen !== 'boolean') return null;
  const context = b.context === undefined ? undefined : readContext(b.context);
  if (context === null) return null;
  return {
    text: b.text.trim(),
    version: b.version,
    commit: b.commit,
    built: b.built,
    device: b.device as DeviceKind,
    homeScreen: b.homeScreen,
    ...(context && { context }),
  };
}

/** The kind of device from the browser's user agent, coarsely: no model, no OS version. */
export function deviceKind(userAgent: string, touchPoints: number): DeviceKind {
  if (/iPhone|iPod/.test(userAgent)) return 'iphone';
  // iPadOS asks for desktop sites and says "Macintosh"; only the touch screen gives it away.
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ipad';
  if (/Android/.test(userAgent)) return 'android';
  return 'desktop';
}
