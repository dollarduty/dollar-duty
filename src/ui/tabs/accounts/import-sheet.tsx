// Import Transactions (YNAB 4 desktop's ImportAccountDialog, PLAN P.1), as a sheet: each account of the files picked in
// turn, with the account it goes into (or Skip), the date format when the file's dates allow more than one, Import
// Memos, Swap with Payees, and the transactions dated before the account's start; what each row will do; then desktop's
// results. The rules, words and rows are the engine's (src/engine/edit/import.ts), the same as desktop's.
import { useMemo, useRef, useSyncExternalStore } from 'react';
import type { Account, Currency } from '../../../engine/budget/model';
import type { OpenBudget } from '../../../engine/budget/session';
import {
  createFileImport,
  DATE_ORDER_NAMES,
  type FileAccount,
  type ImportChoices,
  importCategory,
  missingCategory,
  OUTCOME_NAMES,
} from '../../../engine/edit';
import { CloseButton, ConfirmButton, type IosSheet, Section, SelectRow, useElementEvent } from '../../kit';
import { useBudget, useDevice } from '../../context';
import { failureWords } from '../../../engine/words/problem';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function ImportSheet({
  files,
  problems,
  accounts,
  accountId,
  currency,
  budget,
  onClose,
}: {
  files: FileAccount[];
  problems: string[];
  accounts: Account[];
  accountId: string;
  currency: Currency;
  budget: Pick<OpenBudget, 'importPreview' | 'change' | 'path' | 'view' | 'undoOrRedo'>;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const budgets = useBudget();
  const { bank } = useDevice();
  const model = useMemo(() => {
    const store = storage();
    return createFileImport(files, {
      budget,
      watch: budgets.watch,
      store,
      fallback: () => accountId,
      onImported: (file) => bank.imported(budget.path, file),
    });
  }, [files, budget, budgets, bank, accountId]);
  const { step, problem, results } = useSyncExternalStore(model.subscribe, model.get);
  const { categories } = budget.view();
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  return (
    <ios-sheet ref={sheet} label="Import Transactions">
      <ios-nav-stack>
        <CloseButton />
        {step?.target && <ConfirmButton label="Import" disabled={!step.ready} onClick={model.importFile} />}
        <ios-page heading={step ? 'Import Transactions' : 'Import Results'}>
          <div className="ios-page-body">
            {!step && (
              <>
                {problems.map((p) => (
                  <p key={p} className="ios-section-footer">
                    {p}
                  </p>
                ))}
                {results.map((r, i) => (
                  // Keyed by index: results are in the order made and never reordered.
                  <Section
                    key={i}
                    title={r.into ? `Import from ${r.label} into ${r.into}` : `Import from ${r.label}: Skipped`}
                  >
                    {r.lines.map((l) => (
                      <div key={l} className="ios-row">
                        <span className="ios-row-label grow">{l}</span>
                      </div>
                    ))}
                    {r.undo && (
                      // The toast sits behind this sheet, so the results offer it.
                      <button type="button" className="ios-row tinted" onClick={() => model.undo(r)}>
                        Undo Import
                      </button>
                    )}
                  </Section>
                ))}
                <Section>
                  <button type="button" className="ios-row tinted" onClick={() => sheet.current?.close()}>
                    OK
                  </button>
                </Section>
              </>
            )}
            {step && (
              <>
                <p className="ios-section-footer">
                  {step.of > 1 && `${step.number} of ${step.of} · `}
                  {step.target
                    ? `${step.count} ${step.count === 1 ? 'transaction' : 'transactions'} will be imported from ${step.file.label} (${step.file.fileName}).`
                    : `From ${step.file.label} (${step.file.fileName}).`}
                </p>
                <Section>
                  <SelectRow
                    label="Import Into"
                    value={step.target}
                    shown={step.target ? name(step.target) : 'Skip this account'}
                    onChange={model.setTarget}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                    <option value="">Skip this account</option>
                  </SelectRow>
                  {step.file.account.orders.length > 1 && (
                    <SelectRow
                      label="Date Format"
                      value={step.choices.order}
                      shown={DATE_ORDER_NAMES[step.choices.order]}
                      onChange={(v) => model.setChoices({ order: v as ImportChoices['order'] })}
                    >
                      {step.file.account.orders.map((o) => (
                        <option key={o} value={o}>
                          {DATE_ORDER_NAMES[o]}
                        </option>
                      ))}
                    </SelectRow>
                  )}
                  <label className="ios-row">
                    <span className="ios-row-label grow">Import Memos</span>
                    <input
                      type="checkbox"
                      {...{ switch: '' }}
                      role="switch"
                      aria-checked={step.choices.memos}
                      checked={step.choices.memos}
                      onChange={(e) => model.setChoices({ memos: e.currentTarget.checked })}
                    />
                  </label>
                  <label className="ios-row">
                    <span className="ios-row-label grow">Swap with Payees</span>
                    <input
                      type="checkbox"
                      {...{ switch: '' }}
                      role="switch"
                      aria-checked={step.choices.swap}
                      checked={step.choices.swap}
                      onChange={(e) => model.setChoices({ swap: e.currentTarget.checked })}
                    />
                  </label>
                  {step.beforeStart > 0 && (
                    <label className="ios-row">
                      <span className="ios-row-label grow">
                        Include {step.beforeStart} {step.beforeStart === 1 ? 'transaction' : 'transactions'} dated
                        before account start date
                      </span>
                      <input
                        type="checkbox"
                        {...{ switch: '' }}
                        role="switch"
                        aria-checked={step.choices.includeBeforeStart}
                        checked={step.choices.includeBeforeStart}
                        onChange={(e) => model.setChoices({ includeBeforeStart: e.currentTarget.checked })}
                      />
                    </label>
                  )}
                </Section>
                {!step.target && (
                  <Section>
                    <button type="button" className="ios-row tinted" onClick={model.skip}>
                      Next
                    </button>
                  </Section>
                )}
                {step.offBudget && (
                  <p className="ios-section-footer">Categories are left out: this account is off budget.</p>
                )}
                {step.unreadable && (
                  <p className="ios-section-footer">
                    Some dates in this file can't be read as {DATE_ORDER_NAMES[step.choices.order]}.
                  </p>
                )}
                {problem && <p className="ios-section-footer">{failureWords(problem)}</p>}
                {step.target && !step.unreadable && (
                  <Section title="Transactions">
                    {step.rows.map(({ row, outcome }) => (
                      <div
                        key={row.ynabId}
                        className="ios-row"
                        style={{ opacity: outcome.kind === 'already' || outcome.kind === 'before-start' ? 0.55 : 1 }}
                      >
                        <span className="ios-row-text grow">
                          <span className="ios-row-title">{row.payee || row.memo || '—'}</span>
                          <span className="ios-row-subtitle">
                            {currency.date(row.date)} · {OUTCOME_NAMES[outcome.kind]}
                            {(() => {
                              const c = importCategory(row, outcome, categories);
                              return (
                                c &&
                                ('name' in c ? (
                                  ` · ${c.name}`
                                ) : (
                                  <span className="muted"> · {missingCategory(c.missing)}</span>
                                ))
                              );
                            })()}
                          </span>
                        </span>
                        <span className="ios-row-value">
                          <bdi className="money">{currency.format(row.amount)}</bdi>
                        </span>
                      </div>
                    ))}
                  </Section>
                )}
              </>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
