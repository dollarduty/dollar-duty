// New YNAB's reconcile on desktop's Finish Reconciling: Reconcile first asks whether today's cleared balance is the
// bank's, and Yes reconciles there and then, as most reconciles balance. No asks for the statement (YNAB 4 reconciles
// to a date, so its date too); then a bar over the register says what the cleared balance needs to match it as
// transactions are cleared, with Finish once it does, or an adjustment and Finish. Finish stays a press of its own, as
// in new YNAB: a clear that balances the account part-way through shouldn't lock anything. Adjust balance is desktop's
// own (AccountBalanceDialog), in the account's menu. Find matches is Toolkit for YNAB's Reconciliation Assistance
// (reconcile-assistant): the uncleared transactions that add up to what is missing, one match at a time, to clear.
import { type ReactNode, type RefObject, useMemo, useRef, useState } from 'react';
import type { Account } from '../../engine/budget/model';
import type { Change } from '../../engine/budget/changes';
import { UNCLEARED } from '../../engine/budget/view';
import { useOpenBudget, useView } from '../data/context';
import {
  adjustBalanceChange,
  clearedThrough,
  editText,
  isDay,
  isLiability,
  MATCH_WORDS,
  numericDate,
  reconcileDifference,
  reconcileMatches,
  type Statement,
  typedBalance,
} from '../../engine/edit';
import { Money } from '../ui/Money';
import { Button, DayField, Icon, IconButton, MoneyField, Popover, Stack, Text } from '../kit';

/** A balance typed for the account, with "Overpaid" for a liability (whose balance is entered as owed). */
function useBalanceField(account: Account, initial: number) {
  const { currency } = useView();
  const liability = isLiability(account);
  const [text, setText] = useState(editText(liability ? Math.abs(initial) : initial, currency));
  const [overpaid, setOverpaid] = useState(liability && currency.sign(initial) > 0);
  const balance = typedBalance(account, text, overpaid, currency);
  const input = (label: string) => (
    <>
      <MoneyField autoFocus signed aria-label={label} currency={currency} value={text} onChange={setText} />
      {liability && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--d-text-2)' }}>
          <input type="checkbox" checked={overpaid} onChange={(e) => setOverpaid(e.target.checked)} /> Overpaid
        </label>
      )}
    </>
  );
  return { balance, input, liability };
}

/** New YNAB's first question: is today's cleared balance the bank's? Yes finishes with it; No asks for the statement. */
export function ReconcileMenu({
  account,
  triggerRef,
  onReconcile,
  onFinish,
  onClose,
}: {
  account: Account;
  triggerRef: RefObject<HTMLElement | null>;
  onReconcile: (s: Statement) => void;
  onFinish: (s: Statement) => void;
  onClose: () => void;
}) {
  const view = useView();
  const cleared = clearedThrough(account, view.today, view.currency);
  const [asking, setAsking] = useState(true);
  const since = (
    <Text style={{ color: 'var(--d-muted)', fontSize: 'var(--fs-small)' }}>
      {account.lastReconciled ? `Reconciled ${view.currency.longDate(account.lastReconciled)}` : 'Not yet reconciled'}
    </Text>
  );
  return (
    <Popover
      modal
      triggerRef={triggerRef}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      placement="bottom"
      style={{ width: 275, padding: '5px 8px' }}
    >
      {asking ? (
        <Stack data-reconcile-ask="" style={{ gap: 7, margin: '5px 0' }}>
          <Text style={{ textAlign: 'center' }}>
            Is your current balance
            <br />
            <strong style={{ fontSize: 'var(--fs-title)' }}>
              <Money amount={cleared} symbol />?
            </strong>
          </Text>
          <Stack style={{ flexDirection: 'row', gap: 7 }}>
            <Button style={{ flex: 1 }} onPress={() => setAsking(false)}>
              No
            </Button>
            <Button
              autoFocus
              variant="primary"
              style={{ flex: 1 }}
              onPress={() => onFinish({ date: view.today, balance: cleared })}
            >
              Yes
            </Button>
          </Stack>
          {since}
        </Stack>
      ) : (
        <StatementForm account={account} onReconcile={onReconcile} since={since} />
      )}
    </Popover>
  );
}

/** No: the statement's date and balance, for the bar over the register. */
function StatementForm({
  account,
  onReconcile,
  since,
}: {
  account: Account;
  onReconcile: (s: Statement) => void;
  since: ReactNode;
}) {
  const view = useView();
  const [date, setDate] = useState(view.today);
  const { balance, input, liability } = useBalanceField(account, clearedThrough(account, view.today, view.currency));
  // A statement can't be dated after today; ISO days compare as their dates do.
  const valid = balance !== null && isDay(date) && date <= view.today;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && balance !== null) onReconcile({ date, balance });
      }}
    >
      <Stack style={{ gap: 7, margin: '5px 0' }}>
        <Text>Enter the statement’s date and the balance {liability ? 'owed' : 'of your account'} on it:</Text>
        <DayField
          aria-label="Statement date"
          dates={view.currency.dates}
          today={view.today}
          value={date}
          onChange={setDate}
        />
        {input(liability ? 'Owed on the statement' : 'Statement balance')}
        <Button type="submit" variant="primary" isDisabled={!valid}>
          Reconcile
        </Button>
        {since}
      </Stack>
    </form>
  );
}

/** Actual's ReconcilingMessage with new YNAB's buttons: Finish once it balances, else an adjustment and Finish; Cancel either way. */
export function ReconcilingMessage({
  account,
  statement,
  onClear,
  onFinish,
  onAdjust,
  onExit,
}: {
  account: Account;
  statement: Statement;
  onClear: (ids: string[]) => void;
  onFinish: () => void;
  onAdjust: () => void;
  onExit: () => void;
}) {
  const { currency } = useView();
  const cleared = clearedThrough(account, statement.date, currency);
  const difference = reconcileDifference(account, statement, currency);
  const done = currency.sign(difference) === 0;
  const [finding, setFinding] = useState(false);
  const find = useRef<HTMLButtonElement>(null);
  return (
    <Stack
      data-reconciling=""
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'center',
        backgroundColor: 'var(--d-card)',
        boxShadow: 'var(--d-elevation-1)',
        borderRadius: 10,
        marginTop: 5,
        marginBottom: 15,
        padding: 10,
        gap: 15,
      }}
    >
      {done ? (
        <Stack style={{ flexDirection: 'row', alignItems: 'center', color: 'var(--d-pos-fg)', gap: 3 }}>
          <Icon name="check-circle" size={14} style={{ color: 'inherit' }} />
          Your cleared balance matches your statement.
        </Stack>
      ) : (
        <Text style={{ fontStyle: 'italic', textAlign: 'center', color: 'var(--d-text)' }}>
          Your cleared balance through {currency.longDate(statement.date)}{' '}
          <strong>
            <Money amount={cleared} symbol />
          </strong>{' '}
          needs{' '}
          <strong className="money">
            {difference > 0 ? '+' : ''}
            <Money amount={difference} symbol />
          </strong>{' '}
          to match your statement’s balance of{' '}
          <Text style={{ fontWeight: 'var(--fw-bold)' }}>
            <Money amount={statement.balance} symbol />
          </Text>
        </Text>
      )}
      {!done && (
        <Button ref={find} onPress={() => setFinding(!finding)}>
          Find matches
        </Button>
      )}
      {!done && finding && (
        <MatchesCard
          account={account}
          statement={statement}
          difference={difference}
          triggerRef={find}
          onClear={(ids) => {
            setFinding(false);
            onClear(ids);
          }}
          onClose={() => setFinding(false)}
        />
      )}
      <Button onPress={onExit}>Cancel</Button>
      {done ? (
        <Button variant="primary" onPress={onFinish}>
          Finish
        </Button>
      ) : (
        <Button variant="primary" onPress={onAdjust}>
          Create adjustment &amp; finish
        </Button>
      )}
    </Stack>
  );
}

/** The uncleared transactions that add up to the difference, one match at a time, the likeliest first. Nothing clears until Clear. */
function MatchesCard({
  account,
  statement,
  difference,
  triggerRef,
  onClear,
  onClose,
}: {
  account: Account;
  statement: Statement;
  difference: number;
  triggerRef: RefObject<HTMLElement | null>;
  onClear: (ids: string[]) => void;
  onClose: () => void;
}) {
  const view = useView();
  const open = useOpenBudget();
  const { currency } = view;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, read again
  const found = useMemo(
    () => reconcileMatches(open.search(account.id, UNCLEARED).rows, statement.date, difference, currency.digits),
    [open, view, account.id, statement.date, difference],
  );
  const [at, setAt] = useState(0);
  const place = Math.min(at, found.matches.length - 1);
  const match = found.matches[place];
  const [before, after] = MATCH_WORDS.gap(difference);
  return (
    <Popover
      triggerRef={triggerRef}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      placement="bottom"
      aria-label="Find matches"
      className="dd-matches"
    >
      {match ? (
        <>
          <Text>{MATCH_WORDS.heading(match.length)}</Text>
          <div className="dd-match-rows">
            <table>
              <tbody>
                {match.map((t) => (
                  <tr key={t.id}>
                    <td className="date">{numericDate(t.date, currency.dates)}</td>
                    <td className="payee" title={t.memo ? `${t.payee || 'No payee'}: ${t.memo}` : t.payee}>
                      {t.payee || 'No payee'}
                    </td>
                    <td className="amount">
                      <Money amount={t.amount} symbol />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {found.matches.length > 1 && (
              <>
                <IconButton
                  icon="chevron-left"
                  label="Previous match"
                  className="dd-mirror"
                  isDisabled={place === 0}
                  onPress={() => setAt(place - 1)}
                />
                <Text aria-live="polite" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {MATCH_WORDS.place(place, found)}
                </Text>
                <IconButton
                  icon="chevron-right"
                  label="Next match"
                  className="dd-mirror"
                  isDisabled={place === found.matches.length - 1}
                  onPress={() => setAt(place + 1)}
                />
              </>
            )}
            <Button
              variant="primary"
              style={{ marginInlineStart: 'auto' }}
              onPress={() => onClear(match.map((t) => t.id))}
            >
              Clear
            </Button>
          </Stack>
        </>
      ) : (
        <Text>
          {MATCH_WORDS.none(found, currency.longDate(statement.date))} {before}
          <Money amount={Math.abs(difference)} symbol />
          {after}
        </Text>
      )}
      {found.partial && (
        <Text style={{ color: 'var(--d-muted)', fontSize: 'var(--fs-small)' }}>{MATCH_WORDS.partial}</Text>
      )}
    </Popover>
  );
}

export function AdjustBalance({
  account,
  triggerRef,
  onAdjust,
  onClose,
}: {
  account: Account;
  triggerRef: RefObject<HTMLElement | null>;
  onAdjust: (change: Change) => void;
  onClose: () => void;
}) {
  const view = useView();
  const { balance, input, liability } = useBalanceField(account, account.balance);
  const change = adjustBalanceChange(account, balance, view.today, view.currency);
  const valid = change !== null;
  return (
    <Popover
      modal
      triggerRef={triggerRef}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      placement="bottom end"
      style={{ width: 275, padding: '5px 8px' }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (change) onAdjust(change);
        }}
      >
        <Stack style={{ gap: 7, margin: '5px 0' }}>
          <Text>{liability ? 'What is owed now:' : 'The working balance now:'}</Text>
          {input(liability ? 'Owed now' : 'Working balance')}
          <Text style={{ color: 'var(--d-muted)', fontSize: 'var(--fs-small)' }}>
            YNAB currently has <Money amount={account.balance} symbol />. Saving adds a cleared adjustment for the
            difference, dated today.
          </Text>
          <Button type="submit" variant="primary" isDisabled={!valid}>
            Adjust balance
          </Button>
        </Stack>
      </form>
    </Popover>
  );
}
