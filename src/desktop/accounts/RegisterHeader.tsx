// The register's header: the account's name, when it was reconciled, and its balances.
import { type ReactNode, useEffect, useRef } from 'react';
import type { Account, Transaction } from '../../engine/budget/model';
import { addUp, registerBalances } from '../../engine/budget/totals';
import { CLEARED, UNCLEARED } from '../../engine/budget/view';
import { useView } from '../data/context';
import { localToday, reconciledLabel } from '../model/reconciled';
import { Icon } from '../kit';
import { ClearedMark } from './ClearedMark';
import type { RegisterFilter } from './use-register-filter';

export function RegisterHeader({
  name,
  account,
  filter,
  chosen,
}: {
  name: string;
  account: Account | null | undefined;
  filter: RegisterFilter;
  chosen: Transaction[];
}) {
  const view = useView();
  const balances = registerBalances(view, account ?? null);
  return (
    <header className="dd-reg-head">
      <h1>{name}</h1>
      {/* YNAB's line under the name: when it was reconciled is a detail about the account, not a balance. */}
      {account?.lastReconciled && (
        <p className="dd-reg-meta" title={view.currency.longDate(account.lastReconciled)}>
          <Icon name="lock" size={11} /> {reconciledLabel(account.lastReconciled, localToday(), view.currency.longDate)}
        </p>
      )}
      <div className="dd-balances">
        {/* Each balance is the filter for what it adds up: Uncleared shows the uncleared transactions, whose total
            under the toolbar is this figure; pressed again, it shows every one. */}
        <Figure
          amount={balances.cleared}
          caption="Cleared"
          mark={<ClearedMark cleared />}
          pressed={filter.isOn(CLEARED)}
          onPress={() => filter.toggle(CLEARED)}
          what="the cleared and reconciled transactions"
        />
        <span className="op" aria-hidden="true">
          +
        </span>
        <Figure
          amount={balances.uncleared}
          caption="Uncleared"
          mark={<ClearedMark cleared={false} />}
          pressed={filter.isOn(UNCLEARED)}
          onPress={() => filter.toggle(UNCLEARED)}
          what="the uncleared transactions"
        />
        <span className="op" aria-hidden="true">
          =
        </span>
        <Figure amount={balances.working} caption="Working Balance" pressed={false} what="every transaction" />
        {/* YNAB 4's Selected Total ("Total of all selected transactions"), once more than one row is ticked. */}
        {chosen.length > 1 && (
          <Figure
            className="selected"
            amount={addUp(
              chosen.map((t) => t.amount),
              view.currency.digits,
            )}
            caption={`Selected Total (${chosen.length})`}
            pressed={false}
            what="the selected transactions"
          />
        )}
      </div>
    </header>
  );
}

/** One of the header's balances: the figure over its caption, read caption first. */
function Figure({
  amount,
  caption,
  mark,
  pressed,
  onPress,
  what,
  className,
}: {
  className?: string;
  amount: number;
  caption: string;
  mark?: ReactNode;
  pressed: boolean;
  onPress?: () => void;
  what: string;
}) {
  const { currency } = useView();
  const sign = currency.sign(amount);
  // Pressed here, the filter is a look at what the balance adds up: a click on the page itself, not on a control, ends it.
  // Chosen from the filters, it stays until its chip is closed.
  const startedHere = useRef(false);
  useEffect(() => {
    if (!pressed) startedHere.current = false;
    if (!pressed || !startedHere.current) return;
    const away = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest(
          'button, a, input, select, textarea, label, [contenteditable], [role="button"], [role="checkbox"], [role="option"], [role^="menu"], [role="listbox"], [role="dialog"]',
        )
      )
        return;
      onPress?.();
    };
    document.addEventListener('click', away);
    return () => document.removeEventListener('click', away);
  });
  const inner = (
    <>
      <span className="cap">
        {mark && (
          <span aria-hidden="true" style={{ display: 'inline-flex' }}>
            {mark}
          </span>
        )}
        <span>{caption}</span>
      </span>
      <strong className={sign < 0 ? 'neg money' : sign > 0 ? 'pos money' : 'money'}>
        {currency.format(sign === 0 ? 0 : amount)}
      </strong>
    </>
  );
  // A balance is a button that shows what it adds up; Working Balance and Selected Total are plain figures.
  return onPress ? (
    <button
      type="button"
      className={className ? `fig dd-fig-filter k-layer ${className}` : 'fig dd-fig-filter k-layer'}
      aria-pressed={pressed}
      title={pressed ? 'Show every transaction' : `Show only ${what}`}
      onClick={() => {
        startedHere.current = !pressed;
        onPress();
      }}
    >
      {inner}
    </button>
  ) : (
    <span className={className ? `fig ${className}` : 'fig'}>{inner}</span>
  );
}
