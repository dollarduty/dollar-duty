// What a problem report can say about the minutes before it: the screens shown, the kinds of change made, how the sync
// stood and the last error: its kind, its own message and where in the app's code it happened. Kept in memory only, and
// gone when the page closes. Every trail entry is one of the app's own fixed words (a page's name, a receipt's kind):
// never a name or an amount, which the error message itself may quote (the person sees it before sending). message.ts
// checks the same on the way in to the Worker.
import {
  type Context,
  MAX_ERROR_FRAMES,
  MAX_ERROR_MESSAGE,
  readError,
  readWord,
  RECENT,
  type ViewKind,
} from './message';

interface Budgets {
  watch(listener: (changed: { told: { kind: string; done?: string; verb?: string }[] }) => void): () => void;
  opened(): {
    view(): { rules: 'ynab4' | 'nynab'; path: string; status: { kind: string; problem?: { kind: string } | null } };
  };
}

let entries: { what: string; at: number }[] = [];
let screen = 'start';
let error: { code: string; message?: string } | undefined;
let budgets: Budgets | undefined;
let view: ViewKind = 'phone';

function note(what: string) {
  const word = readWord(what);
  if (word) entries = [...entries, { what: word, at: Date.now() }].slice(-RECENT);
}

/** The screen now showing, by its own fixed name. */
export function noteScreen(name: string) {
  if (name === screen) return;
  screen = readWord(name) ?? 'other';
  note(`screen-${screen}`);
}

/** Something that went wrong and was told to the person, by a fixed name. */
export const noteProblem = (what: string) => note(what);

function nameOf(e: unknown): string {
  if (e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(e.name)) return e.name;
  const name = typeof e === 'object' && e !== null && (e as { name?: unknown }).name;
  return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name) ? name : 'Error';
}

/** The stack frames in `e`, app chunks first, so a crash inside a library still says where the app called it. */
function framesOf(e: unknown): string[] {
  const stack =
    e instanceof Error
      ? (e.stack ?? '')
      : typeof e === 'object' && e !== null && typeof (e as { stack?: unknown }).stack === 'string'
        ? (e as { stack: string }).stack
        : '';
  const frames: { at: string; vendor: boolean }[] = [];
  for (const line of stack.split('\n')) {
    // Chrome writes "    at fn (url:1:2)", Safari and Firefox "fn@url:1:2"; any other line is the message.
    const at =
      /^\s+at .*?([\w.-]+\.[jt]sx?)(?:\?[^:)]*)?:(\d+):(\d+)\)?$/.exec(line) ??
      /^[^@\s]*@\S*?([\w.-]+\.[jt]sx?)(?:\?[^:]*)?:(\d+):(\d+)$/.exec(line);
    if (!at) continue;
    const file = at[1];
    const frame = `${file}:${at[2]}:${at[3]}`;
    if (frames.some((f) => f.at === frame)) continue;
    const vendor =
      line.includes('/node_modules/') ||
      /^(?:react|react-dom|react-aria(?:-components)?|react-stately|scheduler)[-.]/.test(file);
    frames.push({ at: frame, vendor });
  }
  const ordered = [...frames.filter((f) => !f.vendor), ...frames.filter((f) => f.vendor)];
  return ordered.slice(0, MAX_ERROR_FRAMES).map((f) => ` at ${f.at}`);
}

/**
 * An error as its kind and where in the app's code it was thrown: "TypeError at index-ab12.js:1:2345". With the build's
 * commit that finds the line. App frames are listed before library frames; the last few are kept.
 */
export function errorCode(e: unknown): string {
  const name = nameOf(e);
  return readError(name + framesOf(e).join('')) ?? name;
}

/** An error's own message, on one line and shortened, or undefined when it has none. */
export function errorMessage(e: unknown): string | undefined {
  let raw = '';
  if (e instanceof Error) raw = e.message;
  else if (typeof e === 'string' || typeof e === 'number') raw = String(e);
  else if (typeof e === 'object' && e !== null && typeof (e as { message?: unknown }).message === 'string')
    raw = (e as { message: string }).message;
  let spaced = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    spaced += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  const text = spaced.replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > MAX_ERROR_MESSAGE ? `${text.slice(0, MAX_ERROR_MESSAGE - 1)}…` : text;
}

/** Follows this page's budgets and uncaught errors, for the reports sent from it. Returns the function that stops. */
export function followForReports(kind: ViewKind, source: Budgets): () => void {
  view = kind;
  budgets = source;
  const stop = source.watch(({ told }) => {
    for (const r of told) note(r.kind === 'recorded' && r.done ? r.done : r.verb ? `${r.verb}-${r.kind}` : r.kind);
  });
  const thrown = (e: unknown) => {
    error = { code: errorCode(e), message: errorMessage(e) };
    note('error');
  };
  const onError = (e: ErrorEvent) => thrown(e.error);
  const onRejection = (e: PromiseRejectionEvent) => thrown(e.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    stop();
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

/** Where things stand now, for a report. `crash` is the error that brought the screen down, when one did. */
export function contextNow(crash?: unknown): Context {
  const open = (() => {
    try {
      return budgets?.opened().view();
    } catch {
      return undefined;
    }
  })();
  const { kind, problem } = open?.status ?? { kind: 'none', problem: undefined };
  const last = crash === undefined ? error : { code: errorCode(crash), message: errorMessage(crash) };
  return {
    view,
    screen,
    window: `${window.innerWidth}x${window.innerHeight}`,
    ...(open?.path && { rules: open.rules }),
    sync: readWord(problem ? `${kind}-${problem.kind}` : kind) ?? 'other',
    ...(last?.code && { error: last.code }),
    ...(last?.message && { errorMessage: last.message }),
    recent: entries.map(({ what, at }) => ({ what, ago: Math.max(0, Math.round((Date.now() - at) / 1000)) })),
  };
}
