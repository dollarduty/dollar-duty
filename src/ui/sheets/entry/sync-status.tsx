import { useEffect, useState } from 'react';
import type { Status } from '../../../engine/budget/session';
import { syncLine } from './sync-line';

export { isQuiet } from './sync-line';

/** Draws again each minute and on a return to the app, so the line's age ("Synced 12 min ago") stays true. */
function useMinute(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

const CloudOff = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
    <path
      d="M7 18.5h10.2a3.8 3.8 0 0 0 .6-7.55A6 6 0 0 0 6.3 9.4 4.6 4.6 0 0 0 7 18.5zM4 4l16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * The sync's state as one quiet line under the month ("Offline · 3 waiting"), as Mail and Photos show theirs. Nothing
 * shows while syncs go through and the numbers are fresh; once the last sync is five minutes old the line says how old
 * ("Synced 12 min ago") in place of the budget's name, until a sync gets through. It is only text: pulling the list
 * down syncs.
 */
export function SyncStatus({ status, waiting, notSent = 0 }: { status: Status; waiting: number; notSent?: number }) {
  const now = useMinute();
  const p = status.problem;
  const w = syncLine({
    problem: p,
    waiting,
    notSent,
    syncing: status.kind === 'syncing',
    lastSync: status.lastSync,
    now,
  });
  if (!w) return null;
  return (
    <span className={`sync-status${w.stale ? ' stale' : ''}`}>
      {p && p.kind !== 'other-tab' && <CloudOff />}
      <span>{w.line}</span>
    </span>
  );
}
