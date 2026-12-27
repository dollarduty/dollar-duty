// Desktop's Create New Budget, as a page: the budget's name, its currency and the formats
// it writes money and dates in (format-rows.tsx). Its starting categories and whose rules its numbers follow are settled
// without asking (engine/edit/new-budget.ts, Budgets.newBudgetRules). The last choices are kept on this phone; the first time, the phone's own language and region pick them.
import { useState } from 'react';
import { budgetNameProblem } from '../../../engine/budget/changes';
import {
  FORMAT_WORDS,
  NEW_BUDGET_CHOICES,
  type NewBudgetChoices,
  newBudget,
  newBudgetChoices,
} from '../../../engine/edit';
import { useBudget, useDevice } from '../../context';
import { failureWords } from '../../../engine/words/problem';
import { FormatRows } from './format-rows';

/** The form; `onCreated` is given the new budget's path, for the screen to open as it opens any budget. */
export function NewBudgetForm({ onCreated }: { onCreated: (path: string) => void }) {
  const budgets = useBudget();
  const { settings } = useDevice();
  const [kept] = useState(() => settings.section(NEW_BUDGET_CHOICES.name, NEW_BUDGET_CHOICES.defaults));
  const [choices, setChoices] = useState(() => newBudgetChoices(kept.get(), navigator.language));
  const [name, setName] = useState('My Budget');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const problem = budgetNameProblem(name);

  const choose = (patch: Partial<NewBudgetChoices>) => {
    setFailure('');
    setChoices((c) => ({ ...c, ...patch }));
  };
  const create = async () => {
    if (busy || problem) return;
    setBusy(true);
    setFailure('');
    try {
      const path = await budgets.create(newBudget(name, choices, await budgets.newBudgetRules()));
      kept.set(choices);
      onCreated(path);
    } catch (e) {
      setFailure(failureWords(e) || 'The budget could not be created.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="ios-section">
        <h3 className="ios-section-header">Name</h3>
        <div className="ios-group">
          <label className="ios-row">
            <input
              className="ios-field"
              value={name}
              aria-label="Budget name"
              enterKeyHint="done"
              autoComplete="off"
              onInput={(e) => {
                setFailure('');
                setName(e.currentTarget.value);
              }}
            />
          </label>
        </div>
        {problem && name !== '' && (
          <p className="ios-section-footer" role="alert">
            {problem}.
          </p>
        )}
      </section>

      <FormatRows heading="Formats" formats={choices} onChange={choose} note={FORMAT_WORDS.later} />

      <section className="ios-section">
        <div className="ios-group">
          <button
            type="button"
            className="ios-row tinted"
            disabled={busy || problem !== null}
            onClick={() => void create()}
          >
            <span className="ios-row-label grow">{busy ? 'Creating…' : 'Create Budget'}</span>
          </button>
        </div>
        <p className="ios-section-footer" role={failure ? 'alert' : undefined}>
          {failure ||
            'Made in the YNAB folder of your Dropbox, as YNAB4 makes a budget, with this phone as its first device.'}
        </p>
      </section>
    </>
  );
}
