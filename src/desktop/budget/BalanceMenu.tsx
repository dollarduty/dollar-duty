// Actual's BalanceMovementMenu (budget/envelope): a category's Available amount opens it. Move takes budgeted money
// to another category or back to Available to Budget; Cover takes an overspent category's shortfall, or part of it, from
// Available to Budget or another category that holds it (coverFrom), as YNAB's Cover does; the
// overspending choice is YNAB 4's (out of next month's Available to Budget, or kept in the category), and not offered on
// new YNAB's rules, which have no such choice.
import { type ReactElement, type ReactNode, useId, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { useStateOf } from '../ui/state-of';
import { type Category, type CategoryMonth, type Month, RULES_WORDS, toBudgetWord } from '../../engine/budget/model';
import { useChange, useView } from '../data/context';
import {
  coverDefault,
  coverFrom,
  editText,
  moveChange,
  overspendingChange,
  TO_BUDGET,
  toAvailable,
  typedAmount,
} from '../../engine/edit';
import { NoteEditor } from '../ui/NoteEditor';
import { useInspect } from './Inspector';
import { CategoryPick } from '../ui/CategoryPick';
import { Button, MoneyField, PlainButton, Popover, Stack, Tooltip } from '../kit';
import { focusBack } from '../ui/focus-back';

/** The kit's tooltip when there is something to say; the button alone when there isn't. */
const Tip = ({ text, children }: { text: string; children: ReactElement }) =>
  text ? (
    <Tooltip text={text} placement="top">
      {children}
    </Tooltip>
  ) : (
    children
  );

// Made once, not for every cell on every redraw.
const pillButton = css({
  all: 'unset',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  minWidth: 0,
  padding: '0 5px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  cursor: 'pointer',
  borderRadius: 4,
});

type Mode = 'transfer' | 'cover' | 'note' | null;

/**
 * `tip`: what the pill's colour or arrow means, in words; the tooltip shows it, with the category's note, on hover and on
 * focus. A click opens what YNAB's does, with no menu first:
 * Cover for an overspent category, else Move. Under the form, the rest: the category's note, and YNAB 4's overspending
 * choice. The row is picked as it opens, so the inspector shows the category the money leaves.
 */
export function BalanceMenu({
  month,
  category,
  cell,
  tip = [],
  children,
}: {
  month: Month;
  category: Category;
  cell: CategoryMonth;
  tip?: string[];
  children: ReactNode;
}) {
  const view = useView();
  const change = useChange();
  const { select } = useInspect();
  const { currency } = view;
  const trigger = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useStateOf<Mode>(month.month, null);
  const [, , available, handling] = cell;
  const overspent = currency.sign(available) < 0;
  const note = month.notes[category.id] ?? '';
  const others = view.groups.flatMap((g) =>
    g.categories.filter((c) => c.id !== category.id).map((c) => ({ ...c, group: g.name })),
  );
  // Closed by Escape, Cancel or its action, focus goes back to the pill, so the keyboard keeps its place in the table.
  const close = () => {
    setMode(null);
    focusBack(() => trigger.current);
  };
  // What each source holds this month: Available to Budget's figure, or the category's Available.
  const holds = (id: string) => (id === TO_BUDGET ? month.availableToBudget : (month.categories[id]?.[2] ?? 0));
  const carries = view.rules !== 'nynab' && (overspent || handling === 'carry');
  const spoken = overspent
    ? handling === 'credit'
      ? `, ${RULES_WORDS.creditOverspent}`
      : handling === 'carry'
        ? ', overspent, kept in this category'
        : ', overspent with cash'
    : '';
  // What else the pill does, as links under the form: the note, and YNAB 4's overspending choice.
  const more = (
    <div className="dd-form-more">
      <Button variant="bare" onPress={() => setMode('note')}>
        {note ? 'Edit note' : 'Add note'}
      </Button>
      {carries && (
        <Button
          variant="bare"
          onPress={() => {
            change(overspendingChange(handling !== 'carry', month.month, category.id));
            close();
          }}
        >
          {handling === 'carry'
            ? 'Take overspending from next month’s Available to Budget'
            : 'Keep overspending in this category next month'}
        </Button>
      )}
    </div>
  );

  return (
    <>
      <Tip text={[...tip, ...(note ? [`Note: ${note}`] : [])].join('. ')}>
        <PlainButton
          ref={trigger}
          onPress={() => {
            select(category.id, 'available');
            setMode(overspent ? 'cover' : 'transfer');
          }}
          aria-haspopup="dialog"
          aria-expanded={mode !== null}
          className={pillButton}
          aria-label={`${category.name} available, ${currency.format(currency.sign(available) === 0 ? 0 : available)}${spoken}`}
        >
          {children}
          {note && <span style={{ color: 'var(--d-muted)', marginInlineStart: 4 }}>✎</span>}
        </PlainButton>
      </Tip>
      {mode === 'transfer' && (
        <AmountAndCategory
          triggerRef={trigger}
          label={`Move money out of ${category.name}`}
          amountLabel="Move"
          title="To"
          action="Move"
          initial={currency.sign(available) > 0 ? available : 0}
          withAvailable
          toBudget={month.availableToBudget}
          holds={(id) => month.categories[id]?.[2] ?? 0}
          categories={others}
          allows={(amount, to) =>
            to === TO_BUDGET || moveChange(amount, month.month, category.id, available, to, currency) !== null
          }
          onClose={close}
          more={more}
          onSubmit={(amount, to) => {
            const c =
              to === TO_BUDGET
                ? toAvailable(amount, cell, month.month, category.id, currency)
                : moveChange(amount, month.month, category.id, available, to, currency);
            if (c) change(c);
            close();
          }}
        />
      )}
      {mode === 'cover' && (
        <AmountAndCategory
          triggerRef={trigger}
          label={`Cover overspending in ${category.name}`}
          amountLabel="Cover"
          title="From"
          action="Cover"
          initial={-available}
          withAvailable
          start={coverDefault(month.availableToBudget, -available, currency)}
          unchosen
          toBudget={month.availableToBudget}
          holds={holds}
          refuses
          categories={others}
          allows={(amount, from) =>
            coverFrom(amount, cell, month.month, from, holds(from), category.id, currency) !== null
          }
          onClose={close}
          more={more}
          onSubmit={(amount, from) => {
            const c = coverFrom(amount, cell, month.month, from, holds(from), category.id, currency);
            if (c) change(c);
            close();
          }}
        />
      )}
      {mode === 'note' && (
        <NoteEditor
          triggerRef={trigger}
          note={note}
          onSave={(n) => change({ note: n, month: month.month, categoryId: category.id })}
          onClose={close}
        />
      )}
    </>
  );
}

type AmountAndCategoryProps = {
  /** The category picker's label: "To", "From". */
  title: string;
  /** The amount field's visible label, as YNAB's "Move": else the action's word. */
  amountLabel?: string;
  /** What else it offers, under the form (the pill's note and overspending choice). */
  more?: ReactNode;
  /** The submit button's word, else Cover or Transfer. */
  action?: string;
  /** Absent: no amount field (covering overbudgeting, whose amount is all of it). */
  initial?: number;
  /** Available to Budget (Ready to Assign, by the budget's rules) listed first. */
  withAvailable?: boolean;
  /** Available to Budget's figure this month, shown beside its name. */
  toBudget?: number;
  /** What a category holds this month, shown beside its name, so an empty source isn't picked blind. */
  holds?: (categoryId: string) => number;
  /** The choice it starts on, over withAvailable's and unchosen's. '' starts on "Choose a category" (with `unchosen`). */
  start?: string;
  /** Choices `allows` refuses for the amount typed are shown but can't be picked (Cover: a source holding less). */
  refuses?: boolean;
  categories: (Category & { group: string })[];
  /** Whether the amount can go to that choice (a category can't be given more than this one holds). */
  allows?: (amount: number, categoryId: string) => boolean;
  /** Start with no category chosen ("Choose a category"), so a stray Enter can't send money to the first in the list. */
  unchosen?: boolean;
  onSubmit: (amount: number, categoryId: string) => void;
};

/** Transfer, Cover or Move in its own popover under `triggerRef`, with Cancel. */
export function AmountAndCategory({
  triggerRef,
  onClose,
  label,
  ...form
}: AmountAndCategoryProps & { triggerRef: React.RefObject<HTMLElement | null>; onClose: () => void; label?: string }) {
  return (
    <Popover
      triggerRef={triggerRef}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      placement="bottom"
      style={{ padding: 12, width: 280 }}
      aria-label={label}
    >
      <AmountAndCategoryForm {...form} onCancel={onClose} />
    </Popover>
  );
}

/**
 * The form itself: an amount (filled, and selected on focus so typing replaces it), a category, and the action; Cancel
 * only when `onCancel` is given. Drawn in its own popover (AmountAndCategory) or inside another (the month figure's).
 */
export function AmountAndCategoryForm({
  title,
  amountLabel,
  more,
  action,
  initial,
  withAvailable,
  categories,
  allows,
  unchosen,
  toBudget,
  holds,
  start,
  refuses,
  onSubmit,
  onCancel,
}: AmountAndCategoryProps & { onCancel?: () => void }) {
  const { currency, rules } = useView();
  const amountId = useId();
  const [text, setText] = useState(initial === undefined ? '' : editText(initial, currency));
  const [to, setTo] = useState(start ?? (withAvailable ? TO_BUDGET : unchosen ? '' : (categories[0]?.id ?? '')));
  const amount = initial === undefined ? 0 : typedAmount(text, currency);
  const valid =
    to !== '' &&
    (initial === undefined || (amount !== null && currency.sign(amount) > 0 && (allows?.(amount, to) ?? true)));
  const refused = (id: string) =>
    !!refuses && amount !== null && currency.sign(amount) > 0 && !(allows?.(amount, id) ?? true);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSubmit(amount ?? 0, to);
      }}
    >
      <Stack style={{ gap: 8 }}>
        {initial !== undefined && (
          <label
            htmlFor={amountId}
            style={{ color: 'var(--d-text-2)', display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            {amountLabel ?? action ?? 'Amount'}
            <MoneyField
              id={amountId}
              autoFocus
              currency={currency}
              value={text}
              onChange={setText}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
        )}
        <CategoryPick
          label={title}
          value={to}
          onChange={setTo}
          // With no amount (Cover), the category is the form's only field.
          autoFocus={initial === undefined}
          choices={[
            ...(withAvailable
              ? [{ id: TO_BUDGET, name: toBudgetWord(rules, false), amount: toBudget, disabled: refused(TO_BUDGET) }]
              : []),
            ...categories.map((c) => ({
              id: c.id,
              name: c.name,
              group: c.group,
              amount: holds?.(c.id),
              disabled: refused(c.id),
            })),
          ]}
        />
        <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          {onCancel && <Button onPress={onCancel}>Cancel</Button>}
          <Button variant="primary" type="submit" isDisabled={!valid}>
            {action ?? (initial === undefined ? 'Cover' : 'Move')}
          </Button>
        </Stack>
        {more}
      </Stack>
    </form>
  );
}
