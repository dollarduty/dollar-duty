// What only the register's cells need, beside the editors every table shares (ui/cell-editors.tsx): a split line's
// transfer, the mark on a guessed category, and the keys that move between cells.
import type { KeyboardEvent, ReactNode } from 'react';
import { type CategoryGuess, guessReason } from '../../engine/budget/view';
import { useView } from '../data/context';
import { type PayeeOption, payeeOptions } from '../model/register';
import { Autocomplete, type Move, type Option } from '../kit/Autocomplete';
import { fieldInput } from '../ui/cell-editors';

export type Field = 'date' | 'account' | 'checkNumber' | 'payee' | 'memo' | 'category' | 'outflow' | 'inflow';

/**
 * A split line's payee cell, as desktop's split editor has it: another account makes the line a transfer there.
 * Clearing the field leaves none.
 */
export function LineTransferCell({
  initial,
  accountId,
  onPick,
  onCancel,
}: {
  initial: string;
  accountId: string;
  onPick: (to: string | null, move: Move) => void;
  onCancel: () => void;
}) {
  const view = useView();
  const options = (q: string): Option<string>[] =>
    payeeOptions(q, view, accountId, true)
      .flatMap((o: PayeeOption) => (o.kind === 'transfer' ? [o.account] : []))
      .map((a) => ({
        key: a.id,
        label: `Transfer : ${a.name}`,
        group: 'Transfer to/from',
        value: a.id,
        render: a.name,
      }));
  return (
    <Autocomplete
      initial={initial}
      options={options}
      onPick={onPick}
      onEmpty={(move) => onPick(null, move)}
      onCancel={onCancel}
      ariaLabel="Transfer to"
      className={fieldInput}
    />
  );
}

/**
 * A new row's category, with "Suggested" (and why, on hover) when it was guessed for the payee, until one is picked.
 * The name gives way to an ellipsis, never the mark.
 */
export function SuggestedMark({ guess, children }: { guess?: CategoryGuess | null; children: ReactNode }) {
  if (!guess) return <>{children}</>;
  return (
    <span className="dd-guessed">
      <span>{children}</span>
      <span className="dd-suggested" title={guessReason(guess)}>
        Suggested
      </span>
    </span>
  );
}

/** The same field a row down or up: the next row that has one (a transaction or a split's line). */
function fieldBelow(cell: Element, field: string, move: 'down' | 'up'): HTMLElement | null {
  const step = (r: Element | null | undefined) => (move === 'down' ? r?.nextElementSibling : r?.previousElementSibling);
  let other = step(cell.closest('tr'));
  while (other && !other.querySelector(`[data-field="${field}"]`)) other = step(other);
  return other?.querySelector<HTMLElement>(`[data-field="${field}"]`) ?? null;
}

/** Enter and Shift-Enter go to the same field a row down or up, as Actual's table does, opened by a click. */
export function openBelow(cell: HTMLElement, field: Field, move: 'down' | 'up') {
  // At once, as the cell before closes: a frame later, a key typed in between would reach no field.
  fieldBelow(cell, field, move)?.click();
}

/**
 * The arrow keys move between cells while none is open, as in Actual's table: up and down a column, left and right
 * along a row. Enter then opens the cell.
 */
export function arrowKeys(e: KeyboardEvent<HTMLElement>) {
  const cell = e.target as HTMLElement;
  const field = cell.tagName === 'TD' ? cell.dataset.field : undefined;
  if (!field || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
  let to: HTMLElement | null | undefined = null;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') to = fieldBelow(cell, field, e.key === 'ArrowDown' ? 'down' : 'up');
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const cells = [...(cell.closest('tr')?.querySelectorAll<HTMLElement>('td[data-field]') ?? [])];
    to = cells[cells.indexOf(cell) + (e.key === 'ArrowRight' ? 1 : -1)];
  } else return;
  e.preventDefault();
  to?.focus();
}
