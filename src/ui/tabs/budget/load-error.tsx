// As YNAB 4 does: a budget that can't be loaded is offered its latest backup,
// "Error Loading Budget. Restore from your most recent backup version?". Without a backup, only the error is shown.
import { useEffect, useState } from 'react';
import type { Backup, OpenBudget, Problem } from '../../../engine/budget/session';
import { versionLabel } from '../../../engine/words/dates';
import { failureWords, problemWords } from '../../../engine/words/problem';

export function LoadError({
  budget,
  problem = null,
}: {
  budget: Pick<OpenBudget, 'backups' | 'restoreLatest'>;
  problem?: Problem | null;
}) {
  const [latest, setLatest] = useState<Backup | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreProblem, setRestoreProblem] = useState('');

  useEffect(() => {
    if (problem?.kind === 'unsupported-browser') return;
    // No list is no offer: the error alone is what desktop shows when it can't read the backups.
    budget.backups().then(
      (all) => setLatest(all[0] ?? null),
      () => setLatest(null),
    );
  }, [budget, problem?.kind]);

  const restore = async () => {
    setRestoring(true);
    setRestoreProblem('');
    try {
      await budget.restoreLatest();
    } catch (e) {
      setRestoreProblem(`No backup could be loaded. ${failureWords(e)}`.trim());
    } finally {
      setRestoring(false);
    }
  };

  if (problem?.kind === 'unsupported-browser')
    return (
      <div className="card center" role="alert">
        {problemWords(problem)}
      </div>
    );
  if (!latest) return <div className="card muted center">Could not load your budget yet.</div>;
  return (
    <div className="card center" role="alert">
      <p>
        <strong>Error Loading Budget. Restore from your most recent backup version?</strong>
      </p>
      <p className="muted">
        Your budget could not be loaded. Would you like to load your latest saved version: {versionLabel(latest.time)}?
      </p>
      <button type="button" className="ios-empty-button" disabled={restoring} onClick={restore}>
        {restoring ? 'Loading this version…' : 'Restore latest version'}
      </button>
      {restoreProblem && <p className="ios-section-footer warning">{restoreProblem}</p>}
    </div>
  );
}
