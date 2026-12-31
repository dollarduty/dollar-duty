// New Budget, laid out as new YNAB's New Plan: a heading over a hairline, each field under its bold label, the currency
// and its placement side by side, then Cancel and Create at the end. Whose rules the numbers follow is a switch, set as
// last time, or the first time by the budgets the person has (Budgets.newBudgetRules). The starting categories are
// settled without asking (src/engine/edit/new-budget.ts). The last choices are shared with the phone's form; the budget is made by the engine (`budgets.create`) and then opened.
import { useEffect, useState } from 'react';
import { budgetNameProblem } from '../../engine/budget/changes';
import { type Rules, RULES_WORDS } from '../../engine/budget/model';
import {
  FORMAT_WORDS,
  NEW_BUDGET_CHOICES,
  type NewBudgetChoices,
  newBudget,
  newBudgetChoices,
} from '../../engine/edit';
import { useBudgets, useDevice } from '../data/context';
import { Button, TextField } from '../kit';
import { failureWords } from '../../engine/words/problem';
import { FormatFields, Labelled } from './FormatFields';
import { slidePressed } from '../ui/sliding';

export function NewBudget({ onCancel }: { onCancel: () => void }) {
  const budgets = useBudgets();
  const { settings } = useDevice();
  const [kept] = useState(() => settings.section(NEW_BUDGET_CHOICES.name, NEW_BUDGET_CHOICES.defaults));
  const [choices, setChoices] = useState(() => newBudgetChoices(kept.get(), navigator.language));
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const problem = budgetNameProblem(name);
  // Until the person has picked once: what fits the budgets they have. Failing here says nothing; Create asks again and says why.
  const [usual, setUsual] = useState<Rules>();
  const picked = choices.rules !== undefined;
  useEffect(() => {
    if (!picked) budgets.newBudgetRules().then(setUsual, () => {});
  }, [budgets, picked]);
  const rules = choices.rules ?? usual;
  const choose = (patch: Partial<NewBudgetChoices>) => {
    setFailure('');
    setChoices((c) => ({ ...c, ...patch }));
  };
  const create = async () => {
    if (busy || problem) return;
    setBusy(true);
    setFailure('');
    try {
      const path = await budgets.create(newBudget(name, choices, rules ?? (await budgets.newBudgetRules())));
      kept.set(choices);
      await budgets.open(path);
    } catch (e) {
      setFailure(failureWords(e) || 'The budget could not be created.');
      setBusy(false);
    }
  };
  return (
    <form
      className="dd-launch-form"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <h2>New Budget</h2>
      <div className="dd-fields">
        <Labelled label="Budget Name">
          {(id) => (
            <TextField
              id={id}
              autoFocus
              autoComplete="off"
              value={name}
              onChange={(v) => {
                setFailure('');
                setName(v);
              }}
            />
          )}
        </Labelled>
        {problem && name !== '' && (
          <p className="dd-field-note" data-problem role="alert">
            {problem}.
          </p>
        )}
        <div className="dd-labelled">
          <span>{RULES_WORDS.pick.label}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form's fieldset */}
          <div
            ref={slidePressed}
            className="dd-rows-control dd-rows-tray dd-rules-switch"
            role="group"
            aria-label={RULES_WORDS.pick.label}
          >
            {RULES_WORDS.pick.options.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={rules === value}
                disabled={busy}
                onClick={() => choose({ rules: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {rules && <p className="dd-field-note">{RULES_WORDS.pick.notes[rules]}</p>}
        <FormatFields formats={choices} onChange={choose} disabled={busy} note={FORMAT_WORDS.later} />
        {failure && (
          <p className="dd-field-note" data-problem role="alert">
            {failure}
          </p>
        )}
      </div>
      <footer>
        <Button onPress={onCancel} isDisabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" isDisabled={busy || problem !== null}>
          {busy ? 'Creating…' : 'Create Budget'}
        </Button>
      </footer>
    </form>
  );
}
