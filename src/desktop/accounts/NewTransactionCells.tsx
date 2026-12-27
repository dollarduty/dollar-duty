// The new-transaction row's cells, from its account to its cleared mark: each opens where it is clicked or tabbed into.
import type { ReactNode } from 'react';
import { SPLIT } from '../../engine/budget/model';
import { useDevice, useView } from '../data/context';
import { numericDate } from '../model/months';
import { isDay, typedAmount } from '../../engine/edit';
import { NO_CATEGORY, categoryLabel, moveRow, pickPayee } from '../model/register';
import { CategoryCell, fieldInput, PayeeCell, TextCell } from '../ui/cell-editors';
import { type Field, SuggestedMark } from './cells';
import { ClearedMark } from './ClearedMark';
import { Icon } from '../kit';
import type { NewTransactionState } from './use-new-transaction';

export function NewTransactionCells({ at, all }: { at: NewTransactionState; all: boolean }) {
  const view = useView();
  const { settings } = useDevice();
  const {
    row,
    setRow,
    split,
    columns,
    editing,
    setEditing,
    has,
    after,
    cancel,
    keepPlace,
    clears,
    transferTo,
    hasCategory,
    accountName,
    payeeText,
    categoryText,
  } = at;
  const { check, memo } = columns;

  // An open cell ignores clicks: one on its list (a portal) reaches the cell too, and would open what the pick just closed.
  const cell = (field: Field, text: ReactNode, editor: ReactNode, align?: 'right') => (
    <td
      className={editing === field ? 'edit' : undefined}
      style={{ textAlign: align, boxShadow: editing === field ? undefined : `inset 0 0 0 1px var(--d-line)` }}
      tabIndex={editing === field ? undefined : 0}
      onClick={() => editing !== field && has(field) && setEditing(field)}
      onKeyDown={(e) => e.key === 'Enter' && editing !== field && has(field) && setEditing(field)}
    >
      {editing === field ? editor : text}
    </td>
  );
  const amountCell = (column: 'outflow' | 'inflow') =>
    cell(
      column,
      row[column],
      <TextCell
        label={column === 'outflow' ? 'Outflow' : 'Inflow'}
        align="right"
        sums
        initial={row[column]}
        invalid={row[column].trim() !== '' && typedAmount(row[column], view.currency) === null}
        onCommit={(text, move) => {
          if (text.trim() && typedAmount(text, view.currency) === null) return false;
          // Typing into one column empties the other.
          after(column, move, {
            ...row,
            [column]: text,
            ...(text.trim() && { [column === 'outflow' ? 'inflow' : 'outflow']: '' }),
          });
          return true;
        }}
        onCancel={cancel}
      />,
      'right',
    );

  return (
    <>
      {all &&
        cell(
          'account',
          accountName,
          <select
            aria-label="Account"
            // biome-ignore lint/a11y/noAutofocus: the cell opens to pick
            autoFocus
            className={fieldInput}
            value={row.accountId}
            onChange={(e) => setRow(moveRow(row, e.target.value, clears(e.target.value)))}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                after('account', e.shiftKey ? 'prev' : 'next', row);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cancel();
              }
            }}
            onBlur={() => setEditing((f) => (f === 'account' ? null : f))}
          >
            {view.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>,
        )}
      {cell(
        'date',
        isDay(row.date) ? numericDate(row.date, view.currency.dates) : '',
        <TextCell
          type="date"
          dates={view.currency.dates}
          label="Date"
          initial={row.date}
          onCommit={(text, move) => {
            if (!isDay(text)) return false;
            after('date', move, { ...row, date: text });
            return true;
          }}
          onCancel={cancel}
        />,
      )}
      {check &&
        cell(
          'checkNumber',
          row.checkNumber,
          <TextCell
            label="Check number"
            initial={row.checkNumber}
            nextCheck={view.accounts.find((a) => a.id === row.accountId)?.nextCheckNumber ?? 1}
            onCommit={(text, move) => {
              after('checkNumber', move, { ...row, checkNumber: text });
              return true;
            }}
            onCancel={cancel}
          />,
        )}
      {cell(
        'payee',
        payeeText,
        <PayeeCell
          initial={payeeText}
          accountId={row.accountId}
          transfers
          onPick={(pick, move) => {
            // A click in the list moves nowhere: the keyboard stays on the cell.
            if (!move) keepPlace();
            after(
              'payee',
              move,
              pick
                ? {
                    ...pickPayee(row, pick, view, settings.prefs.get().autofill),
                    ...('transferTo' in pick && { lines: null }),
                  }
                : { ...row, payee: null },
            );
          }}
          onCancel={cancel}
        />,
      )}
      {hasCategory ? (
        cell(
          'category',
          split ? (
            <span style={{ color: 'var(--d-muted)', fontStyle: 'italic' }}>
              <Icon name="chevron-down" size={8} style={{ marginRight: 4, verticalAlign: 0 }} />
              Split
            </span>
          ) : (
            <SuggestedMark guess={row.categoryGuess}>
              {categoryLabel(
                { categoryId: row.categoryId, category: categoryText, split: false, transferAccountId: null },
                view.categories,
              )}
            </SuggestedMark>
          ),
          <CategoryCell
            initial={split ? '' : categoryText}
            split={!split && !transferTo}
            availableOn={row.date}
            onPick={(id, move) => {
              if (!move) keepPlace();
              // Passing over a guess leaves it Suggested; another category is the person's own.
              if (id !== SPLIT)
                return after('category', move, {
                  ...row,
                  categoryId: id,
                  categoryGuess: id === row.categoryId ? row.categoryGuess : null,
                  lines: null,
                });
              const next = {
                ...row,
                categoryId: null,
                categoryGuess: null,
                lines: row.lines ?? [{ id: null, categoryId: row.categoryId, amount: 0, memo: '' }],
              };
              if (move === 'next' || move === 'prev') return after('category', move, next);
              // Enter on "Split Transaction" goes to the first line's amount, as Actual moves there.
              setRow(next);
              setEditing(null);
              requestAnimationFrame(() =>
                (
                  document
                    .querySelector('[data-new-row]')
                    ?.nextElementSibling?.querySelector('[data-field="outflow"]') as HTMLElement | null
                )?.click(),
              );
            }}
            onCancel={cancel}
          />,
        )
      ) : (
        <td style={{ color: 'var(--d-muted)' }}>{transferTo ? 'Transfer' : NO_CATEGORY}</td>
      )}
      {memo &&
        cell(
          'memo',
          row.memo,
          <TextCell
            label="Memo"
            initial={row.memo}
            onCommit={(text, move) => {
              after('memo', move, { ...row, memo: text });
              return true;
            }}
            onCancel={cancel}
          />,
        )}
      {amountCell('outflow')}
      {amountCell('inflow')}
      {columns.balance && <td />}
      {columns.cleared && (
        <td style={{ textAlign: 'center' }}>
          <ClearedMark
            cleared={row.cleared}
            onToggle={() => setRow({ ...row, cleared: !row.cleared, clearedSet: true })}
          />
        </td>
      )}
    </>
  );
}
