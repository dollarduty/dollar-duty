// A browser that lost its storage, on a budget this app's devices already write to (engine/sync/adopt.ts): it asks which
// one it is before it syncs, so a wiped phone takes its letter back instead of spending another of the 26.
import { useState } from 'react';
import type { Adoptable, OpenBudget } from '../../../engine/budget/session';
import { failureWords } from '../../../engine/words/problem';

export function ChooseDevice({
  devices,
  budget,
}: {
  devices: Adoptable[];
  budget: Pick<OpenBudget, 'adoptDevice' | 'registerNewDevice'>;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const run = async (act: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await act();
    } catch (e) {
      setProblem(failureWords(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" role="alert">
      <p>
        <strong>Is this phone one of these?</strong>
      </p>
      <p className="muted">
        This budget already has devices from Dollar Duty. If this phone was one of them before its data was cleared,
        choose it so it keeps its device slot. YNAB4 has only 26.
      </p>
      {devices.map((d) => (
        <button
          type="button"
          key={d.deviceGUID}
          className="ios-row"
          disabled={busy}
          onClick={() => run(() => budget.adoptDevice(d.deviceGUID))}
        >
          <span className="ios-row-label grow">
            {d.letter} · {d.name || 'Unnamed device'}
          </span>
          {d.knowledge && <span className="muted small">{d.knowledge}</span>}
        </button>
      ))}
      <button
        type="button"
        className="ios-empty-button"
        disabled={busy}
        onClick={() => run(() => budget.registerNewDevice())}
      >
        No, register as new
      </button>
      {problem && <p className="ios-section-footer warning">{problem}</p>}
    </div>
  );
}
