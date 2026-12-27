// Desktop's File → Load Another Version: the budget's backups in Dropbox, newest first, and one of them made the budget
// after the person says so. Every device then loads that version; what they had not synced is lost, as on desktop.
import { useEffect, useRef, useState } from 'react';
import type { Backup, OpenBudget } from '../../../engine/budget/session';
import { ActionSheet, type IosSheet, Section, useElementEvent, CloseButton } from '../../kit';
import { failureWords } from '../../../engine/words/problem';

/** "Today at 2:05 PM", "Yesterday at 9:12 AM", or "Mar 3, 2026 at 6:40 PM": when a backup was made, in local time. */
export function versionLabel(at: Date, now = new Date()): string {
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = new Date(now);
  if (day.toDateString() === at.toDateString()) return `Today at ${time}`;
  day.setDate(day.getDate() - 1);
  if (day.toDateString() === at.toDateString()) return `Yesterday at ${time}`;
  return `${at.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${time}`;
}

export function VersionsSheet({
  budget,
  onClose,
}: {
  budget: Pick<OpenBudget, 'backups' | 'restore'>;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [asking, setAsking] = useState<Backup | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    budget.backups().then(setBackups, (e: unknown) => {
      setBackups([]);
      setProblem(`The backups could not be listed. ${failureWords(e)}`.trim());
    });
  }, [budget]);

  const restore = async (backup: Backup) => {
    setAsking(null);
    setRestoring(true);
    setProblem('');
    try {
      await budget.restore(backup);
      sheet.current?.close();
    } catch (e) {
      setProblem(`This version could not be loaded. ${failureWords(e)}`.trim());
    } finally {
      setRestoring(false);
    }
  };

  return (
    <ios-sheet ref={sheet} label="Load Another Version">
      <ios-nav-stack>
        <CloseButton />
        <ios-page heading="Load Another Version">
          <div className="ios-page-body">
            <Section title="Backups in Dropbox">
              {backups === null && <div className="ios-row ios-row-label">Looking for backups…</div>}
              {backups?.length === 0 && <div className="ios-row ios-row-label">There are no backups available yet</div>}
              {backups?.map((b) => (
                <button
                  type="button"
                  key={b.file}
                  className="ios-row tinted"
                  disabled={restoring}
                  onClick={() => setAsking(b)}
                >
                  <span className="ios-row-label grow">{versionLabel(b.time)}</span>
                  <span className="ios-row-value">Device {b.letter}</span>
                </button>
              ))}
            </Section>
            <p className={`ios-section-footer${problem ? ' warning' : ''}`} role={problem ? 'alert' : 'status'}>
              {restoring
                ? 'Loading this version…'
                : problem ||
                  'YNAB4 and Dollar Duty back up the budget as they save. Loading a version makes it the budget on every device.'}
            </p>
          </div>
        </ios-page>
      </ios-nav-stack>
      <ActionSheet
        open={asking !== null}
        title={
          asking
            ? `Load the version from ${versionLabel(asking.time)}? Every device will load it, and changes not yet synced on another device will be lost.`
            : undefined
        }
        action="Load This Version"
        onAction={() => asking && restore(asking)}
        onCancel={() => setAsking(null)}
      />
    </ios-sheet>
  );
}
