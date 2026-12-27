// Import Transactions (YNAB 4 desktop's ImportAccountDialog, PLAN P.1), as a sheet: each account of the files picked in
// turn, with the account it goes into (or Skip), the date format when the file's dates allow more than one, Import
// Memos, Swap with Payees, and the transactions dated before the account's start; what each row will do; then desktop's
// results. The rules, words and rows are the engine's (src/engine/edit/import.ts), the same as desktop's.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Account, Currency } from '../../../engine/budget/model';
import { importCounts, transferCounts } from '../../../engine/budget/changes';
import type { OpenBudget } from '../../../engine/budget/session';
import {
  DATE_ORDER_NAMES,
  type FileAccount,
  type ImportChoices,
  importCategory,
  importChange,
  importPlan,
  importResults,
  missingCategory,
  OUTCOME_NAMES,
  rememberAccount,
  rememberedAccount,
  startingChoices,
} from '../../../engine/edit';
import { CloseButton, ConfirmButton, type IosSheet, Section, SelectRow, useElementEvent } from '../../kit';
import { useBudget, useDevice } from '../../context';
import { failureWords } from '../../../engine/words/problem';

interface Result {
  label: string;
  into: string | null;
  lines: string[];
  /** The import's Undo, while it is still the last thing done. The toast sits behind this sheet, so the results offer it. */
  undo?: string;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The account a file went into, for the next one of its kind (a browser that refuses storage keeps none). */
function remember(budget: string, file: FileAccount, accountId: string): void {
  const store = storage();
  if (store) rememberAccount(store, budget, file.account, accountId);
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
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [problem, setProblem] = useState('');
  const file = files[at] as FileAccount | undefined;
  const firstTarget = (f: FileAccount) => {
    const store = storage();
    return (
      (store &&
        rememberedAccount(
          store,
          budget.path,
          f.account,
          accounts.map((a) => a.id),
        )) ??
      accountId
    );
  };
  const [target, setTarget] = useState(() => (file ? firstTarget(file) : ''));
  const [choices, setChoices] = useState<ImportChoices | null>(() =>
    file ? startingChoices(file, currency.dateLocale) : null,
  );
  const view = budget.view();
  // The receipt of each change this budget reports, so an import's Undo can be offered with its results.
  const budgets = useBudget();
  const { bank } = useDevice();
  const lastUndo = useRef<string | null>(null);
  useEffect(
    () =>
      budgets.watch((e) => {
        if (e.budget !== budget.path) return;
        for (const t of e.told)
          lastUndo.current = t.kind === 'recorded' && t.done === 'transactions-imported' ? (t.entry ?? null) : null;
      }),
    [budgets, budget.path],
  );

  const plan = useMemo(
    () =>
      file && choices && target
        ? importPlan(file.account, file.kind, choices, target, currency.locale, currency.digits)
        : null,
    [file, choices, target, currency],
  );
  // `view` is in the deps on purpose: a new view is a changed budget, previewed again.
  const preview = useMemo(() => (plan ? budget.importPreview(plan) : null), [budget, view, plan]);
  const beforeStart = useMemo(
    () =>
      plan
        ? (budget
            .importPreview({ ...plan, includeBeforeStart: false })
            ?.rows.filter((r) => r.outcome.kind === 'before-start').length ?? 0)
        : 0,
    [budget, view, plan],
  );

  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  const next = (r: Result) => {
    setResults([...results, r]);
    setProblem('');
    const n = at + 1;
    setAt(n);
    if (files[n]) {
      setTarget(firstTarget(files[n]));
      setChoices(startingChoices(files[n], currency.dateLocale));
    }
  };
  const doImport = () => {
    if (!file || !plan || !preview) return;
    const counts = importCounts(preview);
    lastUndo.current = null;
    const saved = budget.change(importChange(plan));
    // Nothing new to import is no failure: desktop reports it as its results.
    if (!saved.saved && counts.imported > 0) return setProblem(failureWords(saved.problem));
    remember(budget.path, file, plan.accountId);
    bank.imported(budget.path, file);
    next({
      label: file.label,
      into: name(plan.accountId),
      lines: importResults(counts, Boolean(preview.startingBalance), transferCounts(preview, name)),
      undo: lastUndo.current ?? undefined,
    });
  };

  const rows = preview?.rows ?? [];
  const count = rows.filter((r) => 'tx' in r.outcome).length;
  return (
    <ios-sheet ref={sheet} label="Import Transactions">
      <ios-nav-stack>
        <CloseButton />
        {file && target && <ConfirmButton label="Import" disabled={!plan || !preview} onClick={doImport} />}
        <ios-page heading={file ? 'Import Transactions' : 'Import Results'}>
          <div className="ios-page-body">
            {!file && (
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
                      <button
                        type="button"
                        className="ios-row tinted"
                        onClick={() => {
                          if (r.undo) budget.undoOrRedo(r.undo);
                          setResults(
                            results.map((x) => (x === r ? { ...x, undo: undefined, lines: ['Import undone.'] } : x)),
                          );
                        }}
                      >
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
            {file && choices && (
              <>
                <p className="ios-section-footer">
                  {files.length > 1 && `${at + 1} of ${files.length} · `}
                  {target
                    ? `${count} ${count === 1 ? 'transaction' : 'transactions'} will be imported from ${file.label} (${file.fileName}).`
                    : `From ${file.label} (${file.fileName}).`}
                </p>
                <Section>
                  <SelectRow
                    label="Import Into"
                    value={target}
                    shown={target ? name(target) : 'Skip this account'}
                    onChange={setTarget}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                    <option value="">Skip this account</option>
                  </SelectRow>
                  {file.account.orders.length > 1 && (
                    <SelectRow
                      label="Date Format"
                      value={choices.order}
                      shown={DATE_ORDER_NAMES[choices.order]}
                      onChange={(v) => setChoices({ ...choices, order: v as ImportChoices['order'] })}
                    >
                      {file.account.orders.map((o) => (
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
                      aria-checked={choices.memos}
                      checked={choices.memos}
                      onChange={(e) => setChoices({ ...choices, memos: e.currentTarget.checked })}
                    />
                  </label>
                  <label className="ios-row">
                    <span className="ios-row-label grow">Swap with Payees</span>
                    <input
                      type="checkbox"
                      {...{ switch: '' }}
                      role="switch"
                      aria-checked={choices.swap}
                      checked={choices.swap}
                      onChange={(e) => setChoices({ ...choices, swap: e.currentTarget.checked })}
                    />
                  </label>
                  {preview?.canIncludeBeforeStart && beforeStart > 0 && (
                    <label className="ios-row">
                      <span className="ios-row-label grow">
                        Include {beforeStart} {beforeStart === 1 ? 'transaction' : 'transactions'} dated before account
                        start date
                      </span>
                      <input
                        type="checkbox"
                        {...{ switch: '' }}
                        role="switch"
                        aria-checked={choices.includeBeforeStart}
                        checked={choices.includeBeforeStart}
                        onChange={(e) => setChoices({ ...choices, includeBeforeStart: e.currentTarget.checked })}
                      />
                    </label>
                  )}
                </Section>
                {!target && (
                  <Section>
                    <button
                      type="button"
                      className="ios-row tinted"
                      onClick={() => next({ label: file.label, into: null, lines: [] })}
                    >
                      Next
                    </button>
                  </Section>
                )}
                {target && accounts.find((a) => a.id === target)?.onBudget === false && (
                  <p className="ios-section-footer">Categories are left out: this account is off budget.</p>
                )}
                {target && !plan && (
                  <p className="ios-section-footer">
                    Some dates in this file can't be read as {DATE_ORDER_NAMES[choices.order]}.
                  </p>
                )}
                {problem && <p className="ios-section-footer">{problem}</p>}
                {target && plan && (
                  <Section title="Transactions">
                    {rows.map(({ row, outcome }) => (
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
                              const c = importCategory(row, outcome, view.categories);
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
