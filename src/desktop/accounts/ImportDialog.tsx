// Import Transactions (YNAB 4 desktop's ImportAccountDialog, PLAN P.1): each account of the files picked in turn, with
// the account it goes into (or Skip), the date format when the file's dates allow more than one, Swap with Payees,
// Import memos, and the transactions dated before the account's start; a preview of what each row will do; then
// desktop's results. The rules, words and rows are the engine's (src/engine/edit/import.ts), the same as the phone's.
import { useMemo, useRef, useSyncExternalStore } from 'react';
import type { ImportPreview } from '../../engine/budget/changes';
import {
  createFileImport,
  DATE_ORDER_NAMES,
  type FileAccount,
  importCategory,
  missingCategory,
  OUTCOME_NAMES,
} from '../../engine/edit';
import { useBudgets, useDevice, useOpenBudget, useView } from '../data/context';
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

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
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
  const budgets = useBudgets();
  const { bank } = useDevice();
  // Read as each file starts: the page's account going away underneath doesn't start the import over.
  const pageAccount = useRef(accountId);
  pageAccount.current = accountId;
  const model = useMemo(() => {
    const store = storage();
    return createFileImport(files, {
      budget: open,
      watch: budgets.watch,
      store,
      fallback: (accounts) => pageAccount.current ?? accounts[0]?.id ?? SKIP,
      onImported: (file) => bank.imported(open.path, file),
    });
  }, [files, open, budgets, bank]);
  const { step, problem, results } = useSyncExternalStore(model.subscribe, model.get);

  if (!step) {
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

  const { file, target, choices, count, beforeStart } = step;
  return (
    <Dialog title="Import Transactions" width={760} onClose={onClose}>
      <Stack style={{ gap: 12 }}>
        <Text>
          {step.of > 1 && `${step.number} of ${step.of} · `}
          {target
            ? `${count} ${count === 1 ? 'transaction' : 'transactions'} will be imported from ${file.label} (${file.fileName}) into:`
            : `From ${file.label} (${file.fileName}):`}
        </Text>
        <Stack row align="center" gap={12} style={{ flexWrap: 'wrap' }}>
          <Select
            aria-label="Import into"
            value={target}
            onChange={model.setTarget}
            options={[...view.accounts.map((a) => [a.id, a.name] as const), [SKIP, 'Skip this account'] as const]}
          />
          {file.account.orders.length > 1 && (
            <Select
              aria-label="Date format"
              value={choices.order}
              onChange={(order) => model.setChoices({ order })}
              options={file.account.orders.map((o) => [o, DATE_ORDER_NAMES[o]] as const)}
            />
          )}
        </Stack>
        <Stack row gap={16} style={{ flexWrap: 'wrap', fontSize: 'var(--fs-small)' }}>
          <label>
            <input
              type="checkbox"
              checked={choices.memos}
              onChange={(e) => model.setChoices({ memos: e.target.checked })}
            />{' '}
            Import memos
          </label>
          <label title="Memos are imported into the payee field, and payees into the memo field.">
            <input
              type="checkbox"
              checked={choices.swap}
              onChange={(e) => model.setChoices({ swap: e.target.checked })}
            />{' '}
            Swap with Payees
          </label>
          {beforeStart > 0 && (
            <label>
              <input
                type="checkbox"
                checked={choices.includeBeforeStart}
                onChange={(e) => model.setChoices({ includeBeforeStart: e.target.checked })}
              />{' '}
              Include {beforeStart} {beforeStart === 1 ? 'transaction' : 'transactions'} dated before account start date
            </label>
          )}
        </Stack>
        {step.offBudget && (
          <Text style={{ fontSize: 'var(--fs-small)', color: 'var(--d-muted)' }}>
            Categories are left out: this account is off budget.
          </Text>
        )}
        {step.unreadable && (
          <Text style={{ color: 'var(--d-neg-fg)' }}>
            Some dates in this file can't be read as {DATE_ORDER_NAMES[choices.order]}.
          </Text>
        )}
        {target && !step.unreadable && (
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
                {step.rows.map(({ row, outcome }) => (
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
        {problem && <Text style={{ color: 'var(--d-neg-fg)' }}>{failureWords(problem)}</Text>}
        <Stack row justify="flex-end" gap={8}>
          <Button onPress={onClose}>Cancel</Button>
          {target ? (
            <Button variant="primary" isDisabled={!step.ready} onPress={model.importFile}>
              Import
            </Button>
          ) : (
            <Button variant="primary" onPress={model.skip}>
              Next
            </Button>
          )}
        </Stack>
      </Stack>
    </Dialog>
  );
}
