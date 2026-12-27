// A sync problem on the desktop (the "Toast + chip" design, stories/problem-playground): a toast says it (Notifications.tsx)
// and, while it holds, a mark beside Sync names it in a word or two (Titlebar.tsx); clicking the mark brings the toast
// back. The two share the problem as it stands here and one event on the window, so they never hold each other.
import { useRef } from 'react';
import type { Problem } from '../../engine/budget';
import { useView } from '../data/context';

const SHOW = 'dd-problem-show';

export const showProblem = (): void => {
  window.dispatchEvent(new Event(SHOW));
};

export function onShowProblem(f: () => void): () => void {
  window.addEventListener(SHOW, f);
  return () => window.removeEventListener(SHOW, f);
}

/**
 * The problem the last sync left, held while the next one runs: a sync starts with no problem (upload.ts), and the
 * mark and the toast would otherwise drop it and bring it straight back, or say "Synced" when nothing was. A device
 * to choose is not one: the page asks it (ChooseDevice).
 */
export function useProblem(): Problem | null {
  const { status } = useView();
  const held = useRef<Problem | null>(null);
  if (status.kind !== 'syncing') held.current = status.problem?.kind === 'choose-device' ? null : status.problem;
  return held.current;
}

/**
 * When changes began to wait, unbroken since: null while none wait. Counted from when this page first saw them wait,
 * so changes left from before it opened count from the opening (sync-note.ts STUCK_MS).
 */
export function useWaitingSince(): number | null {
  const { waiting } = useView();
  const since = useRef<number | null>(null);
  if (waiting === 0) since.current = null;
  else if (since.current === null) since.current = Date.now();
  return since.current;
}
