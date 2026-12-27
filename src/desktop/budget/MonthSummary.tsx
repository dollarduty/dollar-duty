// A month's summary, as YNAB lays it out: Available to Budget as a big figure on the month's card, or the phone's pill
// (its menu moves money to a category or covers overbudgeting), and the sums it is made of in the phone's own words and
// signs (engine summaryLines). On the card, a click on the figure opens its breakdown (YNAB's: what adds, what takes
// away, then the sum) with the Move form (or Cover) under it. The month's note is an icon in the card's tools (MonthNote). The card is
// MonthCard.tsx.
import { useRef, useState } from 'react';
import { AGE_OF_MONEY_WORDS, ageMeasuredOn, dateOfMoney, DAYS_OF_BUFFERING_WORDS, daysOfBufferingText } from '../../engine/budget/view';
import { balanceKind, type Month, type Rules, toBudgetHeading, toBudgetWord } from '../../engine/budget/model';
import { futureWarningWords, summaryLines, summaryPart } from '../../engine/budget/plan';
import { useChange, useView } from '../data/context';
import { coverOverbudget, fromAvailable } from '../../engine/edit';
import { cellOf } from '../model/budget-grid';
import { monthName, numericDate } from '../model/months';
import { useChanged } from '../ui/changed';
import { NoteEditor } from '../ui/NoteEditor';
import { AmountAndCategory, AmountAndCategoryForm } from './BalanceMenu';
import { Button, Icon, Menu, Popover, Tooltip } from '../kit';
import { focusBack } from '../ui/focus-back';

/** "Available to Budget", or "Overbudgeted" when the month has given out more than it had (new YNAB's "Ready to Assign" on its rules, "All Money Assigned" at zero there): the same words as the phone. Sum rows use toBudgetWord. */
export const toBudgetLabel = (kind: 'neg' | 'zero' | 'pos', rules?: Rules) => toBudgetHeading(rules, kind);

/**
 * Available to Budget as the phone's pill, or (`look="figure"`) as a month card's big coloured figure with its label
 * under it. The pill's click opens Actual's ToBudgetMenu: move it to a category, or cover overbudgeting. The figure's
 * opens its breakdown (Breakdown) with the Move form right under it (Cover, when overbudgeted): one click to see why the
 * figure is what it is, and to give it a job. It floats, so the card needs no fold and its rows never move.
 */
export function ToBudget({ month, look = 'pill' }: { month: Month; look?: 'pill' | 'figure' }) {
  const view = useView();
  const change = useChange();
  const { currency, rules } = view;
  const button = useRef<HTMLButtonElement>(null);
  const [moving, setMoving] = useState<'menu' | 'move' | 'cover' | null>(null);
  const figure = look === 'figure';
  const categories = view.groups.flatMap((g) => g.categories.map((c) => ({ ...c, group: g.name })));
  const kind = balanceKind(currency, month.availableToBudget);
  const named = monthName(month.month, currency.dates);
  const changed = useChanged(month.availableToBudget, month.month);
  // What each category holds this month, beside its name in the pickers.
  const holds = (id: string) => month.categories[id]?.[2] ?? 0;
  const move = (amount: number, to: string) => {
    const c = fromAvailable(amount, cellOf(month, to), month.month, to, currency);
    if (c) change(c);
  };
  const cover = (from: string) => {
    const c = coverOverbudget(month.availableToBudget, cellOf(month, from), month.month, from, currency);
    if (c) change(c);
  };
  // Done in the figure's popover: close it and land back on the figure (the form that held focus is gone).
  const done = () => {
    setMoving(null);
    focusBack(() => button.current);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        // Named by what it shows, then the month (WCAG 2.5.3 Label in Name): "₹540.00 Available to Budget, March 2026".
        aria-label={`${currency.format(kind === 'zero' ? 0 : month.availableToBudget)} ${toBudgetLabel(kind, rules)}, ${named}`}
        aria-haspopup={figure ? 'dialog' : 'menu'}
        aria-expanded={moving === 'menu'}
        onClick={() => setMoving('menu')}
        className={`dd-atb ${figure ? 'dd-atb-figure ' : ''}${kind}`}
        title={month.note || undefined}
        data-changed={changed}
      >
        <span className="amount money" data-atb-amount="">
          {currency.format(kind === 'zero' ? 0 : month.availableToBudget)}
        </span>{' '}
        <span className="label">{toBudgetLabel(kind, rules)}</span>
      </button>
      {figure ? (
        <Popover triggerRef={button} isOpen={moving === 'menu'} onOpenChange={(o) => !o && setMoving(null)} placement="bottom" offset={6} className="dd-atb-pop" aria-label={`${toBudgetLabel(kind, rules)}, ${named}`}>
          <section className="dd-atb-math" aria-label={`${toBudgetLabel(kind, rules)}, ${named}`}>
            <p className="dd-atb-math-head">{named}</p>
            <Breakdown month={month} />
            {kind !== 'zero' && (
              <div className="dd-atb-move">
                {kind === 'pos' ? (
                  <AmountAndCategoryForm
                    title="Move to:"
                    action="Move"
                    initial={month.availableToBudget}
                    categories={categories}
                    holds={holds}
                    unchosen
                    onSubmit={(amount, to) => {
                      move(amount, to);
                      done();
                    }}
                  />
                ) : (
                  <AmountAndCategoryForm
                    title="Take from:"
                    categories={categories}
                    holds={holds}
                    unchosen
                    onSubmit={(_, from) => {
                      cover(from);
                      done();
                    }}
                  />
                )}
              </div>
            )}
          </section>
        </Popover>
      ) : (
        <Popover triggerRef={button} isOpen={moving === 'menu'} onOpenChange={(o) => !o && setMoving(null)} placement="bottom">
          <Menu
            items={[
              { name: 'move', text: 'Move to a category', disabled: kind !== 'pos' },
              ...(kind === 'neg' ? [{ name: 'cover', text: 'Cover overbudgeting' }] : []),
            ]}
            onMenuSelect={(n) => setMoving(n as 'move' | 'cover')}
          />
        </Popover>
      )}
      {moving === 'move' && (
        <AmountAndCategory
          triggerRef={button}
          title="Move to:"
          action="Move"
          initial={month.availableToBudget}
          categories={categories}
          holds={holds}
          onClose={() => setMoving(null)}
          onSubmit={(amount, to) => {
            move(amount, to);
            setMoving(null);
          }}
        />
      )}
      {moving === 'cover' && (
        <AmountAndCategory
          triggerRef={button}
          title="Take from:"
          categories={categories}
          holds={holds}
          onClose={() => setMoving(null)}
          onSubmit={(_, from) => {
            cover(from);
            setMoving(null);
          }}
        />
      )}
    </>
  );
}

/**
 * Money taken from a future month: a warning chip under Ready to Assign naming that month and showing its own negative
 * figure; pressing it shows the month. Toolkit for YNAB drew a plain red button by Ready to Assign for this case;
 * Dollar Duty also names the month and goes there.
 */
export function FutureWarning({ month, onShow }: { month: Month; onShow: (month: string) => void }) {
  const { currency, rules } = useView();
  const named = monthName(month.month, currency.dates);
  const words = futureWarningWords(rules, named);
  const figure = currency.format(month.availableToBudget);
  return (
    <Button variant="bare" className="dd-future-warning" aria-label={`${words}, ${figure}`} onPress={() => onShow(month.month)}>
      <Icon name="alert" size={12} />
      <span className="dd-future-warning-text">{words}</span>
      <bdi className="money">{figure}</bdi>
      <Icon name="chevron-right" size={12} className="dd-mirror" />
    </Button>
  );
}

/**
 * YNAB's breakdown of Available to Budget: the sums that add, under a +, then the ones that take away, under a −, then
 * the sum. No subtotals: every figure here is one of the engine's own (summaryLines, availableToBudget), so nothing is
 * re-added and the sum is the only total. A zero goes where its kind belongs (a line marked `takes` only ever takes away).
 */
export function Breakdown({ month }: { month: Month }) {
  const { currency, rules, daysOfBuffering, today } = useView();
  const kind = balanceKind(currency, month.availableToBudget);
  const lines = summaryLines(month, currency);
  const takes = (l: { amount: number; takes?: boolean }) => currency.sign(l.amount) < 0 || (currency.sign(l.amount) === 0 && l.takes === true);
  const groups = [
    { side: 'pos', name: 'Adds', items: lines.filter((l) => !takes(l)) },
    { side: 'neg', name: 'Takes away', items: lines.filter(takes) },
  ];
  return (
    <div className="dd-breakdown">
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <section key={g.name} className="dd-breakdown-group" aria-label={g.name}>
              <div className="dd-breakdown-head">
                <span className="dd-breakdown-sign" data-sign={g.side} aria-hidden="true" />
                <span>{g.name}</span>
              </div>
              {g.items.map((l) => (
                <div key={l.label} className="dd-breakdown-row">
                  <span>{l.label}</span>
                  <bdi className="money">{summaryPart(l.amount, currency)}</bdi>
                </div>
              ))}
            </section>
          ),
      )}
      <div className="dd-breakdown-sum" data-kind={kind}>
        <span>{toBudgetWord(rules, kind === 'neg')}</span>
        <bdi className="money">{currency.format(kind === 'zero' ? 0 : month.availableToBudget)}</bdi>
      </div>
      {month.ageOfMoney != null && <AgeOfMoneyRow age={month.ageOfMoney} month={month.month} />}
      {/* Days of Buffering is worked out as of today, so it belongs to the current month only. */}
      {daysOfBuffering && month.month === today.slice(0, 7) && (
        <div className="dd-breakdown-row dd-breakdown-age" title={daysOfBuffering.days == null ? DAYS_OF_BUFFERING_WORDS.needsHistory : DAYS_OF_BUFFERING_WORDS.about}>
          <span>{DAYS_OF_BUFFERING_WORDS.label}</span>
          <bdi className="money">{daysOfBufferingText(daysOfBuffering)}</bdi>
        </div>
      )}
    </div>
  );
}

/** The month's Age of Money, with its Date of Money (the day it is measured on less the age) in the kit's tooltip, and on press. */
function AgeOfMoneyRow({ age, month }: { age: number; month: string }) {
  const { currency, today } = useView();
  const [shown, setShown] = useState(false);
  const day = dateOfMoney(ageMeasuredOn(month, today), age);
  const date = day ? numericDate(day, currency.dates) : null;
  const days = (
    <>
      <span>{AGE_OF_MONEY_WORDS.label}</span>
      <bdi>{AGE_OF_MONEY_WORDS.days(age)}</bdi>
    </>
  );
  if (!date) {
    return (
      <div className="dd-breakdown-row dd-breakdown-age" title={AGE_OF_MONEY_WORDS.about}>
        {days}
      </div>
    );
  }
  return (
    <>
      <Tooltip text={`${AGE_OF_MONEY_WORDS.dateOfMoney}: \u2066${date}\u2069`} placement="top">
        <Button variant="bare" className="dd-breakdown-row dd-breakdown-age" aria-expanded={shown} onPress={() => setShown((open) => !open)}>
          {days}
        </Button>
      </Tooltip>
      {shown && (
        <div className="dd-breakdown-row dd-breakdown-age">
          <span>{AGE_OF_MONEY_WORDS.dateOfMoney}</span>
          <bdi>{date}</bdi>
        </div>
      )}
    </>
  );
}

/** The sums Available to Budget is made of, then (`total`) Available to Budget itself, as a list of terms and figures. */
export function SummaryList({ month, total = false }: { month: Month; total?: boolean }) {
  const { currency, rules } = useView();
  const kind = balanceKind(currency, month.availableToBudget);
  return (
    <dl>
      {summaryLines(month, currency).flatMap((line) => [
        <dt key={`${line.label}-t`}>{line.label}</dt>,
        <dd key={`${line.label}-d`}>
          <span className="money">{summaryPart(line.amount, currency)}</span>
        </dd>,
      ])}
      {total && (
        <>
          <dt className="total">{toBudgetWord(rules, kind === 'neg')}</dt>
          <dd className={`total ${kind}`}>
            <span className="money">{currency.format(kind === 'zero' ? 0 : month.availableToBudget)}</span>
          </dd>
        </>
      )}
    </dl>
  );
}

/**
 * The month's note, as YNAB shows it on the month: a line under the card's top, its text (one line, trimmed) or "Enter a
 * note…" while it has none. A click opens the note's editor.
 */
export function MonthNote({ month }: { month: Month }) {
  const { currency } = useView();
  const change = useChange();
  const trigger = useRef<HTMLButtonElement>(null);
  const [noting, setNoting] = useState(false);
  const firstLine = month.note.split('\n')[0];
  // An icon in the card's tools, under Auto-Assign's bolt, the way Auto-Assign is: its tip says what it is, or the note's
  // first line once there is one, and the icon takes the accent while the month has a note.
  return (
    <>
      <Tooltip text={month.note ? firstLine : 'Add a note'}>
        <Button ref={trigger} variant="bare" className="dd-month-note" data-empty={month.note ? undefined : ''}
          aria-label={`${month.note ? 'Note' : 'Add a note'}, ${monthName(month.month, currency.dates)}`} aria-description={month.note || undefined}
          onPress={() => setNoting(true)} style={{ padding: 4 }}>
          <Icon name="note" size={14} />
        </Button>
      </Tooltip>
      {noting && <NoteEditor triggerRef={trigger} note={month.note} onSave={(note) => change({ note, month: month.month, categoryId: null })} onClose={() => setNoting(false)} />}
    </>
  );
}
