// What a problem report can say about the minutes before it: the screens shown, the kinds of change made, how the sync
// stood and the last error. Kept in memory only, and gone when the page closes. Every entry is one of the app's own fixed
// words (a page's name, a receipt's kind): never a name, an amount, a note, or an error's message, which can quote them.
// message.ts checks the same on the way in to the Worker.
import { type Context, readError, readWord, RECENT, type ViewKind } from './message';

interface Budgets {
  watch(listener: (changed: { told: { kind: string; done?: string; verb?: string }[] }) => void): () => void;
  opened(): {
    view(): { rules: 'ynab4' | 'nynab'; path: string; status: { kind: string; problem?: { kind: string } | null } };
  };
}

let entries: { what: string; at: number }[] = [];
let screen = 'start';
let error: string | undefined;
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

/**
 * An error as its kind and where in the app's code it was thrown: "TypeError at index-ab12.js:1:2345". With the build's
 * commit that finds the line. Its message is left out.
 */
export function errorCode(e: unknown): string {
  const name = e instanceof Error && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : 'Error';
  const stack = e instanceof Error ? (e.stack ?? '') : '';
  const frames = stack.split('\n').flatMap((line) => {
    // Chrome writes "    at fn (url:1:2)", Safari and Firefox "fn@url:1:2"; any other line is the message.
    const at =
      /^\s+at .*?([\w.-]+\.[jt]sx?)(?:\?[^:)]*)?:(\d+):(\d+)\)?$/.exec(line) ??
      /^[^@\s]*@\S*?([\w.-]+\.[jt]sx?)(?:\?[^:]*)?:(\d+):(\d+)$/.exec(line);
    return at ? [` at ${at[1]}:${at[2]}:${at[3]}`] : [];
  });
  return readError(name + frames.slice(0, 3).join('')) ?? name;
}

/** Follows this page's budgets and uncaught errors, for the reports sent from it. Returns the function that stops. */
export function followForReports(kind: ViewKind, source: Budgets): () => void {
  view = kind;
  budgets = source;
  const stop = source.watch(({ told }) => {
    for (const r of told) note(r.kind === 'recorded' && r.done ? r.done : r.verb ? `${r.verb}-${r.kind}` : r.kind);
  });
  const thrown = (e: unknown) => {
    error = errorCode(e);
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
  const last = crash === undefined ? error : errorCode(crash);
  return {
    view,
    screen,
    window: `${window.innerWidth}x${window.innerHeight}`,
    ...(open?.path && { rules: open.rules }),
    sync: readWord(problem ? `${kind}-${problem.kind}` : kind) ?? 'other',
    ...(last && { error: last }),
    recent: entries.map(({ what, at }) => ({ what, ago: Math.max(0, Math.round((Date.now() - at) / 1000)) })),
  };
}
