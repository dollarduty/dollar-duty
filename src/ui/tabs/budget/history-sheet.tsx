// Recent Moves: what was changed on this phone, newest first, each with Undo or Redo. A change that
// desktop has since changed again says so and can't be undone from here (docs/undo-redo-spec.md).
import { useRef } from 'react';
import type { HistoryRow } from '../../../engine/budget/model';
import { type IosNavStack, type IosSheet, useElementEvent, CloseButton } from '../../kit';

function dayLabel(at: number, dates: string) {
  const d = new Date(at);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Intl.DateTimeFormat(dates, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

function status(e: HistoryRow): string | null {
  if (e.blocked) return `${e.blocked}. Not ${e.undone ? 'redone' : 'undone'}.`;
  if (e.pending) return e.pending === 'undo' ? 'Undone, waiting to sync' : 'Redone, waiting to sync';
  return e.undone ? 'Undone' : null;
}

export function HistorySheet({
  history,
  dates,
  onToggle,
  onClose,
}: {
  history: HistoryRow[];
  dates: string;
  onToggle: (entryId: string) => void;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  useElementEvent(sheet, 'closed', onClose);
  const days: { label: string; entries: HistoryRow[] }[] = [];
  for (const e of history) {
    const label = dayLabel(e.at, dates);
    const last = days[days.length - 1];
    if (last?.label === label) last.entries.push(e);
    else days.push({ label, entries: [e] });
  }
  return (
    <ios-sheet ref={sheet} label="Recent Moves">
      <ios-nav-stack ref={nav}>
        <CloseButton />
        <ios-page heading="Recent Moves">
          <div className="ios-page-body">
            {days.length === 0 && (
              <div className="ios-empty">
                <svg className="ios-empty-icon" viewBox="0 0 24 24" width="44" height="44" aria-hidden="true">
                  <path
                    d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7.5V12l3 2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <strong>No Recent Moves</strong>
                Budget changes, notes and transactions you change on this phone show up here, and can be undone.
              </div>
            )}
            {days.map((day) => (
              <section className="ios-section" key={day.label}>
                <div className="ios-section-header">{day.label}</div>
                <div className="ios-group">
                  {day.entries.map((e) => (
                    <button
                      type="button"
                      className="ios-row history-row"
                      key={e.id}
                      onClick={() => onToggle(e.id)}
                      aria-label={`${e.undone ? 'Redo' : 'Undo'}: ${e.label}`}
                    >
                      <span className="history-text">
                        <span className={`ios-row-label ${e.undone ? 'history-undone' : ''}`}>{e.label}</span>
                        {status(e) && <span className={`history-status ${e.blocked ? 'warn' : ''}`}>{status(e)}</span>}
                      </span>
                      <span className="history-action">{e.undone ? 'Redo' : 'Undo'}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
