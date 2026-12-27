// A browser that lost its storage, on a budget this app's devices already write to (engine/sync/adopt.ts): the desktop
// asks which one it is before it syncs, so it takes its letter back instead of spending another of the 26. Nothing can
// load until it is answered, so the question is the page: a card in the real but empty frame, where the budget will be.
// Taking a device asks once more, as a device another browser still syncs as is taken from it. launch.css draws it, with the launch chooser's rows.
import { useState } from 'react';
import type { Adoptable, OpenBudget } from '../../engine/budget/session';
import { Button } from '../kit';
import { failureWords } from '../../engine/words/problem';

export function ChooseDevice({
  devices,
  budget,
}: {
  devices: Adoptable[];
  budget: Pick<OpenBudget, 'adoptDevice' | 'registerNewDevice'>;
}) {
  // The device asked about before it is taken, then the one being taken ('' for a new device), while it syncs.
  const [confirming, setConfirming] = useState<Adoptable | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');

  const run = async (guid: string, act: () => Promise<void>) => {
    setBusy(guid);
    setProblem('');
    try {
      await act();
    } catch (e) {
      setProblem(failureWords(e));
      setConfirming(null);
    } finally {
      setBusy(null);
    }
  };

  if (confirming) {
    const d = confirming;
    const taking = busy === d.deviceGUID;
    return (
      <div className="dd-device-dock">
        <section className="dd-launch-card dd-device-card" aria-labelledby="dd-device-title">
          <header className="dd-chooser-head">
            <h2 id="dd-device-title">Sync as device {d.letter}?</h2>
          </header>
          <p className="dd-device-lead">
            If another browser still syncs as {d.letter}
            {d.name ? ` (${d.name})` : ''}, it will register again as a new device the next time it syncs.
          </p>
          <div className="dd-device-actions">
            <Button isDisabled={taking} onPress={() => setConfirming(null)}>
              Back
            </Button>
            <Button
              variant="primary"
              isDisabled={taking}
              onPress={() => run(d.deviceGUID, () => budget.adoptDevice(d.deviceGUID))}
            >
              {taking ? 'Syncing…' : `Sync as ${d.letter}`}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="dd-device-dock">
      <section className="dd-launch-card dd-device-card" aria-labelledby="dd-device-title">
        <header className="dd-chooser-head">
          <h2 id="dd-device-title">Is this browser one of these?</h2>
        </header>
        <p className="dd-device-lead">
          This budget already has devices from Dollar Duty. If this browser was one of them before its data was cleared,
          choose it so it keeps its device slot. YNAB4 has only 26.
        </p>
        {problem && (
          <p className="dd-device-lead dd-device-problem" role="alert">
            {problem}
          </p>
        )}
        <div className="dd-choices">
          {devices.map((d) => (
            <button
              key={d.deviceGUID}
              type="button"
              className="dd-choice"
              disabled={busy !== null}
              onClick={() => setConfirming(d)}
            >
              <span className="dd-choice-name dd-device-name">
                <span className="dd-device-letter" aria-hidden="true">
                  {d.letter}
                </span>
                {d.name || 'Unnamed device'}
                <span className="dd-device-sr"> (device {d.letter})</span>
              </span>
              <span className="dd-choice-meta">
                <span className="dd-choice-arrow" aria-hidden="true">
                  ›
                </span>
              </span>
            </button>
          ))}
        </div>
        <div className="dd-device-actions">
          <Button isDisabled={busy !== null} onPress={() => run('', () => budget.registerNewDevice())}>
            {busy === '' ? 'Registering…' : 'Register as a new device'}
          </Button>
        </div>
      </section>
    </div>
  );
}
