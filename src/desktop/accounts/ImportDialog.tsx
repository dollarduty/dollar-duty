// Import Transactions (YNAB 4 desktop's ImportAccountDialog, PLAN P.1): each account of the files picked in turn, with
// the account it goes into (or Skip), the date format when the file's dates allow more than one, Swap with Payees,
// Import memos, and the transactions dated before the account's start; a preview of what each row will do; then
// desktop's results. The rules, words and rows are the engine's (src/engine/edit/import.ts), the same as the phone's.
import { useMemo, useState } from 'react';
import { importCounts, type ImportPreview, transferCounts } from '../../engine/budget/changes';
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
} from '../../engine/edit';
import { useChange, useDevice, useOpenBudget, useReads, useView } from '../data/context';
import { Button, Dialog, Select, Stack, Text } from '../kit';
import { Money } from '../ui/Money';
import { failureWords } from '../../engine/words/problem';

const SKIP = '';

/** The row's category, or the file's name for one the budget hasn't, muted. */
function CategoryShown({
  row,
  outcome,
}: {
  row: ImportPreview['rows'][number]['row'];
  outcome: ImportPreview['rows'][number]['outcome'];
}) {
  const view = useView();
  const c = importCategory(row, outcome, view.categories);
  if (!c) return null;
  return 'name' in c ? c.name : <Text style={{ color: 'var(--d-muted)' }}>{missingCategory(c.missing)}</Text>;
}

interface Result {
  label: string;
  into: string | null;
  lines: string[];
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

export function ImportDialog({
  files,
  problems,
  accountId,
  onClose,
}: {
  files: FileAccount[];
  problems: string[];
  accountId: string | null;
  onClose: () => void;
}) {
  const view = useView();
  const open = useOpenBudget();
  const reads = useReads();
  const change = useChange();
  const { bank } = useDevice();
  const accounts = view.accounts;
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
          open.path,
          f.account,
          accounts.map((a) => a.id),
        )) ??
      accountId ??
      accounts[0]?.id ??
      SKIP
    );
  };
  const [target, setTarget] = useState(() => (file ? firstTarget(file) : SKIP));
  const [choices, setChoices] = useState<ImportChoices | null>(() =>
    file ? startingChoices(file, view.currency.dateLocale) : null,
  );

  const plan = useMemo(
    () =>
      file && choices && target
        ? importPlan(file.account, file.kind, choices, target, view.currency.locale, view.currency.digits)
        : null,
    [file, choices, target, view.currency],
  );
  const preview = useMemo<ImportPreview | null>(() => (plan ? reads.importPreview(plan) : null), [reads, plan]);
  // How many are before the start, whether or not they're included.
  const beforeStart = useMemo(
    () =>
      plan
        ? (reads
            .importPreview({ ...plan, includeBeforeStart: false })
            ?.rows.filter((r) => r.outcome.kind === 'before-start').length ?? 0)
        : 0,
    [reads, plan],
  );

  const next = (r: Result) => {
    const done = [...results, r];
    setResults(done);
    setProblem('');
    const n = at + 1;
    setAt(n);
    if (files[n]) {
      setTarget(firstTarget(files[n]));
      setChoices(startingChoices(files[n], view.currency.dateLocale));
    }
  };

  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';

  const doImport = () => {
    if (!file || !plan || !preview) return;
    const counts = importCounts(preview);
    const saved = change(importChange(plan));
    // Nothing new to import is no failure: desktop reports it as its results.
    if (!saved.saved && counts.imported > 0) return setProblem(failureWords(saved.problem));
    remember(open.path, file, plan.accountId);
    bank.imported(open.path, file);
    next({
      label: file.label,
      into: name(plan.accountId),
      lines: importResults(counts, Boolean(preview.startingBalance), transferCounts(preview, name)),
    });
  };

  if (!file) {
    return (
      <Dialog title="Import Results" width={520} onClose={onClose}>
        <Stack style={{ gap: 12 }}>
          {problems.map((p) => (
            <Text key={p} style={{ color: 'var(--d-neg-fg)' }}>
              {p}
            </Text>
          ))}
          {results.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: results are in the order made and never reordered
            <Stack key={i} style={{ gap: 4 }}>
              <Text style={{ fontWeight: 'var(--fw-semibold)' }}>
                {r.into ? `Import from ${r.label} into ${r.into}:` : `Import from ${r.label}: Skipped`}
              </Text>
              {r.lines.map((l) => (
                <Text key={l} style={{ fontSize: 'var(--fs-small)' }}>
                  {l}
                </Text>
              ))}
            </Stack>
          ))}
          <Stack row justify="flex-end">
            <Button variant="primary" autoFocus onPress={onClose}>
              OK
            </Button>
          </Stack>
        </Stack>
      </Dialog>
    );
  }

  const rows = preview?.rows ?? [];
  const count = rows.filter((r) => 'tx' in r.outcome).length;
  const onBudget = accounts.find((a) => a.id === target)?.onBudget !== false;
  return (
    <Dialog title="Import Transactions" width={760} onClose={onClose}>
      <Stack style={{ gap: 12 }}>
        <Text>
          {files.length > 1 && `${at + 1} of ${files.length} · `}
          {target
            ? `${count} ${count === 1 ? 'transaction' : 'transactions'} will be imported from ${file.label} (${file.fileName}) into:`
            : `From ${file.label} (${file.fileName}):`}
        </Text>
        <Stack row align="center" gap={12} style={{ flexWrap: 'wrap' }}>
          <Select
            aria-label="Import into"
            value={target}
            onChange={setTarget}
            options={[...accounts.map((a) => [a.id, a.name] as const), [SKIP, 'Skip this account'] as const]}
          />
          {file.account.orders.length > 1 && choices && (
            <Select
              aria-label="Date format"
              value={choices.order}
              onChange={(order) => setChoices({ ...choices, order })}
              options={file.account.orders.map((o) => [o, DATE_ORDER_NAMES[o]] as const)}
            />
          )}
        </Stack>
        {choices && (
          <Stack row gap={16} style={{ flexWrap: 'wrap', fontSize: 'var(--fs-small)' }}>
            <label>
              <input
                type="checkbox"
                checked={choices.memos}
                onChange={(e) => setChoices({ ...choices, memos: e.target.checked })}
              />{' '}
              Import memos
            </label>
            <label title="Memos are imported into the payee field, and payees into the memo field.">
              <input
                type="checkbox"
                checked={choices.swap}
                onChange={(e) => setChoices({ ...choices, swap: e.target.checked })}
              />{' '}
              Swap with Payees
            </label>
            {preview?.canIncludeBeforeStart && beforeStart > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={choices.includeBeforeStart}
                  onChange={(e) => setChoices({ ...choices, includeBeforeStart: e.target.checked })}
                />{' '}
                Include {beforeStart} {beforeStart === 1 ? 'transaction' : 'transactions'} dated before account start
                date
              </label>
            )}
          </Stack>
        )}
        {!onBudget && (
          <Text style={{ fontSize: 'var(--fs-small)', color: 'var(--d-muted)' }}>
            Categories are left out: this account is off budget.
          </Text>
        )}
        {target && !plan && (
          <Text style={{ color: 'var(--d-neg-fg)' }}>
            Some dates in this file can't be read as {choices ? DATE_ORDER_NAMES[choices.order] : 'this format'}.
          </Text>
        )}
        {target && plan && (
          <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid var(--d-line)', borderRadius: 6 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
              <thead>
                <tr style={{ textAlign: 'start', color: 'var(--d-text-2)' }}>
                  {['Date', 'Payee', 'Category', 'Memo', 'Amount', 'Import'].map((h) => (
                    <th
                      key={h}
                      style={{
                        padding: '6px 8px',
                        textAlign: h === 'Amount' ? 'end' : 'start',
                        position: 'sticky',
                        top: 0,
                        background: 'var(--d-card)',
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ row, outcome }) => (
                  <tr
                    key={row.ynabId}
                    style={{
                      borderTop: '1px solid var(--d-line)',
                      opacity: outcome.kind === 'already' || outcome.kind === 'before-start' ? 0.55 : 1,
                    }}
                  >
                    <td style={{ padding: '4px 8px', whiteSpace: 'nowrap' }}>{view.currency.date(row.date)}</td>
                    <td style={{ padding: '4px 8px' }}>{row.payee}</td>
                    <td style={{ padding: '4px 8px' }}>
                      <CategoryShown row={row} outcome={outcome} />
                    </td>
                    <td style={{ padding: '4px 8px' }}>{row.memo}</td>
                    <td style={{ padding: '4px 8px', textAlign: 'end', whiteSpace: 'nowrap' }}>
                      <Money amount={row.amount} />
                    </td>
                    <td style={{ padding: '4px 8px', whiteSpace: 'nowrap' }}>{OUTCOME_NAMES[outcome.kind]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {problem && <Text style={{ color: 'var(--d-neg-fg)' }}>{problem}</Text>}
        <Stack row justify="flex-end" gap={8}>
          <Button onPress={onClose}>Cancel</Button>
          {target ? (
            <Button variant="primary" isDisabled={!plan || !preview} onPress={doImport}>
              Import
            </Button>
          ) : (
            <Button variant="primary" onPress={() => next({ label: file.label, into: null, lines: [] })}>
              Next
            </Button>
          )}
        </Stack>
      </Stack>
    </Dialog>
  );
}
