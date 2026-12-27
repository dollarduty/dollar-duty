// Plan Settings' "Rename Budget" and "Delete Budget", for the budget open now (Budgets.rename, Budgets.remove), in the
// words desktop uses (engine/words/budget-file.ts). Each says what it does to the budget's other devices before it does
// it; a refusal (a name desktop refuses, no connection) is shown on the sheet, and nothing changed.
import { useRef, useState } from 'react';
import { budgetNameProblem } from '../../../engine/budget/changes';
import type { BudgetView } from '../../../engine/budget/session';
import { deleteWords, RENAME_NOTE } from '../../../engine/words/budget-file';
import { waitingWords } from '../../../engine/words/receipt';
import { useBudget } from '../../context';
import { failureWords } from '../../../engine/words/problem';
import { CloseButton, ConfirmButton, type IosSheet, useElementEvent } from '../../kit';

const failed = (e: unknown) => failureWords(e);

export function RenameBudgetSheet({ view, onClose }: { view: Pick<BudgetView, 'path' | 'name'>; onClose: () => void }) {
  const budgets = useBudget();
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [name, setName] = useState(view.name);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const problem = budgetNameProblem(name);

  const rename = async () => {
    if (busy || problem) return;
    if (name.trim() === view.name) return sheet.current?.close();
    setBusy(true);
    setFailure('');
    try {
      await budgets.rename(view.path, name);
      sheet.current?.close();
    } catch (e) {
      setBusy(false);
      setFailure(failed(e));
    }
  };

  return (
    <ios-sheet ref={sheet} label="Rename Budget">
      <ios-nav-stack>
        <CloseButton />
        <ConfirmButton label="Rename" disabled={busy || !!problem} onClick={() => void rename()} />
        <ios-page heading="Rename Budget">
          <div className="ios-page-body">
            <form
              className="ios-section"
              onSubmit={(e) => {
                e.preventDefault();
                void rename();
              }}
            >
              <h3 className="ios-section-header">Name</h3>
              <div className="ios-group">
                <label className="ios-row">
                  <input
                    className="ios-field"
                    value={name}
                    aria-label="Budget name"
                    enterKeyHint="done"
                    autoComplete="off"
                    disabled={busy}
                    onInput={(e) => {
                      setFailure('');
                      setName(e.currentTarget.value);
                    }}
                  />
                </label>
              </div>
              {failure || (problem && name !== '') ? (
                <p className="ios-section-footer warning" role="alert">
                  {failure || (problem ? problem.concat('.') : '')}
                </p>
              ) : (
                <p className="ios-section-footer">{busy ? 'Renaming…' : RENAME_NOTE}</p>
              )}
            </form>
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}

export function DeleteBudgetSheet({
  view,
  onClose,
}: {
  view: Pick<BudgetView, 'path' | 'name' | 'waiting'>;
  onClose: () => void;
}) {
  const budgets = useBudget();
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  // Kept as the sheet opened: once deleted, the view is of no budget.
  const [{ path, name, waiting }] = useState(() => ({
    path: view.path,
    name: view.name,
    waiting: view.waiting ? waitingWords({ name: view.name, waiting: view.waiting, waitingElsewhere: [] }) : undefined,
  }));

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setFailure('');
    try {
      await budgets.remove(path);
      sheet.current?.close();
    } catch (e) {
      setBusy(false);
      setFailure(failed(e));
    }
  };

  return (
    <ios-sheet ref={sheet} label="Delete Budget">
      <ios-nav-stack>
        <CloseButton />
        <ios-page heading="Delete Budget">
          <div className="ios-page-body">
            <section className="ios-section">
              {deleteWords(name, waiting).map((line) => (
                <p key={line} className="ios-section-footer">
                  {line}
                </p>
              ))}
            </section>
            <section className="ios-section">
              <div className="ios-group">
                <button type="button" className="ios-row destructive" disabled={busy} onClick={() => void remove()}>
                  {busy ? 'Deleting…' : `Delete “${name}”`}
                </button>
              </div>
              {failure && (
                <p className="ios-section-footer warning" role="alert">
                  {failure}
                </p>
              )}
            </section>
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
