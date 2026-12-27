// A loan's details and its payoff, in the side panel at the register's reading end (ui/SidePanel.tsx), as the budget's
// inspector docks there. New YNAB keeps a loan's rate, minimum payment and escrow on the account and its Loan Planner
// shows when it is paid off and what paying more saves; Dollar Duty keeps those details beside the budget
// (sync/entries-file.ts), never in YNAB 4's files, and works the payoff from the account's balance (core/loans.ts).
// Borrowed from YNAB's Loan Planner and Bankrate's calculator: the extra payment is a what-if, never saved, and the
// payoff answers at once as it is typed. As its simulator has them: a chart of the projected balance (reports/LoanChart.tsx), a
// one-time extra payment, and a target month that says what to pay.
import { type ComponentType, Suspense, useState } from 'react';
import { type Account, type LoanTerms, setOnDay } from '../../engine/budget/model';
import {
  LOAN_WORDS,
  loanCharge,
  type LoanOffer,
  loanOffers,
  loanPaymentBy,
  type LoanPlan,
  loanPlan,
  type PlanPayoff,
  typedRate,
} from '../../engine/budget/plan';
import { editText, typedAmount } from '../../engine/edit';
import { monthAndYear } from '../../engine/words/dates';
import { useOpenBudget, useView } from '../data/context';
import { monthName } from '../model/months';
import { failureWords } from '../model/sync-note';
import { Money } from '../ui/Money';
import { SidePanel } from '../ui/SidePanel';
import { Button, MoneyField, Select, Stack, Text, TextField } from '../kit';

const EMPTY: LoanTerms = { kind: 'other', rates: {}, payments: {}, escrow: {} };
// Loaded when first drawn, as the Reports page is: it brings recharts, which the registers come up without.
/** The chart of the projected balance: a report's chart (reports/LoanChart.tsx), handed down by the app, which knows both. */
export type LoanChartType = ComponentType<{ accountId: string; balances: LoanPlan['balances'] }>;
const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

export function LoanPanel({
  account,
  asked,
  onClose,
  Chart,
}: {
  account: Account;
  asked: number;
  onClose: () => void;
  Chart: LoanChartType;
}) {
  const view = useView();
  const open = useOpenBudget();
  const { currency } = view;
  const terms = view.loans[account.id] ?? { ...EMPTY, kind: account.type === 'Mortgage' ? 'mortgage' : 'other' };
  const now = loanPlan(terms, account.balance, view.today, 0, currency.digits);
  const shown = (n: number) => (n ? editText(n, currency) : '');
  const [rate, setRate] = useState(now.rate ? String(now.rate) : '');
  const [payment, setPayment] = useState(shown(now.payment));
  const [escrow, setEscrow] = useState(shown(now.escrow));
  const [extra, setExtra] = useState('');
  const [once, setOnce] = useState('');
  const [byMonth, setByMonth] = useState('');
  const [byYear, setByYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const typed = {
    rate: typedRate(rate),
    payment: payment.trim() ? typedAmount(payment, currency) : 0,
    escrow: escrow.trim() ? typedAmount(escrow, currency) : 0,
    extra: extra.trim() ? typedAmount(extra, currency) : 0,
    once: once.trim() ? typedAmount(once, currency) : 0,
  };
  const edited: LoanTerms | null =
    typed.rate !== null && typed.payment !== null && typed.escrow !== null
      ? {
          ...terms,
          rates: setOnDay(terms.rates, view.today, typed.rate),
          payments: setOnDay(terms.payments, view.today, typed.payment),
          escrow: setOnDay(terms.escrow, view.today, typed.escrow),
        }
      : null;
  const changed =
    edited !== null &&
    (edited.rates !== terms.rates || edited.payments !== terms.payments || edited.escrow !== terms.escrow);
  const plan =
    edited && typed.extra !== null && typed.once !== null
      ? loanPlan(edited, account.balance, view.today, typed.extra, currency.digits, typed.once)
      : null;
  const by = byMonth && byYear ? `${byYear}-${byMonth}` : null;
  const needed =
    by && edited && typed.once !== null
      ? loanPaymentBy(edited, account.balance, view.today, by, currency.digits, typed.once)
      : null;

  const offers = loanOffers(account, view.loans[account.id], view.today, currency.digits);

  const save = async () => {
    if (!edited) return;
    setBusy(true);
    setProblem(null);
    try {
      await open.setLoan(account.id, edited);
    } catch (e) {
      setProblem(failureWords(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel
      className="dd-inspector dd-loan"
      label="Loan"
      titleId="dd-loan-title"
      title={LOAN_WORDS.title}
      subtitle={`${LOAN_WORDS.kind[terms.kind]} · ${account.name}`}
      asked={asked}
      onClose={onClose}
    >
      <Stack style={{ gap: 12, padding: '10px 14px' }}>
        <form
          className="dd-insp-card dd-insp-form"
          aria-label={`${account.name}’s loan details`}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="dd-insp-field">
            <span>{LOAN_WORDS.rate}</span>
            <TextField
              className="k-money-field"
              inputMode="decimal"
              dir="ltr"
              placeholder="0%"
              aria-label={LOAN_WORDS.rate}
              aria-invalid={typed.rate === null || undefined}
              value={rate}
              onChange={setRate}
            />
          </div>
          <div className="dd-insp-field">
            <span>{LOAN_WORDS.payment}</span>
            <MoneyField currency={currency} aria-label={LOAN_WORDS.payment} value={payment} onChange={setPayment} />
          </div>
          <div className="dd-insp-field">
            <span>{LOAN_WORDS.escrow}</span>
            <MoneyField currency={currency} aria-label={LOAN_WORDS.escrow} value={escrow} onChange={setEscrow} />
          </div>
          {problem && (
            <Text role="alert" style={{ color: 'var(--d-warn-fg)' }}>
              {problem}
            </Text>
          )}
          {changed && (
            <div className="dd-insp-actions">
              <Button type="submit" variant="primary" isDisabled={busy}>
                Save
              </Button>
            </div>
          )}
        </form>
        {offers[0] && <Charge key={offers[0].payment} offer={offers[0]} more={offers.length - 1} />}
        <section className="dd-insp-card" aria-label="Payoff">
          {!plan?.payment ? (
            <Text style={{ color: 'var(--d-muted)' }}>{LOAN_WORDS.noTerms}</Text>
          ) : (
            <>
              <Payoff payoff={plan.withExtra} />
              <Suspense fallback={null}>
                <Chart accountId={account.id} balances={plan.balances} />
              </Suspense>
              <div className="dd-insp-field">
                <span>{LOAN_WORDS.extra}</span>
                <MoneyField currency={currency} aria-label={LOAN_WORDS.extra} value={extra} onChange={setExtra} />
              </div>
              <div className="dd-insp-field">
                <span>{LOAN_WORDS.once}</span>
                <MoneyField currency={currency} aria-label={LOAN_WORDS.once} value={once} onChange={setOnce} />
              </div>
              {plan.saved && plan.saved.months + plan.saved.interest > 0 && (
                <Text style={{ color: 'var(--d-text-2)' }}>
                  Saves <Money amount={plan.saved.interest} symbol /> in interest and{' '}
                  {LOAN_WORDS.duration(plan.saved.months)}.
                </Text>
              )}
              {account.balance < 0 && (
                <>
                  <div className="dd-insp-field">
                    <span>{LOAN_WORDS.target}</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Select
                        aria-label={`${LOAN_WORDS.target}: month`}
                        options={[
                          ['', 'Month'] as const,
                          ...MONTHS.map((m) => [m, monthName(`2000-${m}`, currency.dates, false)] as const),
                        ]}
                        value={byMonth}
                        onChange={setByMonth}
                        style={{ flex: 1 }}
                      />
                      <Select
                        aria-label={`${LOAN_WORDS.target}: year`}
                        options={[
                          ['', 'Year'] as const,
                          ...Array.from({ length: 41 }, (_, i) => String(Number(view.today.slice(0, 4)) + i)).map(
                            (y) => [y, y] as const,
                          ),
                        ]}
                        value={byYear}
                        onChange={setByYear}
                        style={{ flex: 1 }}
                      />
                    </div>
                  </div>
                  {by && by <= view.today.slice(0, 7) && (
                    <Text style={{ color: 'var(--d-warn-fg)' }}>{LOAN_WORDS.pastTarget}</Text>
                  )}
                  {needed && (
                    <div role="status">
                      <div className="dd-insp-line">
                        <span>{LOAN_WORDS.payEach}</span>
                        <strong style={{ fontWeight: 'var(--fw-semibold)' }}>
                          <Money amount={needed.payment} symbol />
                        </strong>
                      </div>
                      {needed.extra > 0 ? (
                        <div className="dd-insp-line">
                          <span>{LOAN_WORDS.overMinimum}</span>
                          <Money amount={needed.extra} symbol />
                        </div>
                      ) : (
                        <Text style={{ color: 'var(--d-text-2)' }}>{LOAN_WORDS.minimumEnough}</Text>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      </Stack>
    </SidePanel>
  );
}

/** The interest and escrow of the oldest payment without them, prefilled and written only by Add; the next follows it. */
function Charge({ offer, more }: { offer: LoanOffer; more: number }) {
  const { currency } = useView();
  const open = useOpenBudget();
  const [text, setText] = useState(editText(offer.amount, currency));
  const amount = typedAmount(text, currency);
  const valid = amount !== null && currency.sign(amount) > 0;
  return (
    <form
      className="dd-insp-card dd-insp-form"
      aria-label={LOAN_WORDS.charge(offer.escrow)}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) open.change(loanCharge(offer, amount));
      }}
    >
      <div className="dd-insp-field">
        <span>{LOAN_WORDS.charge(offer.escrow)}</span>
        <MoneyField currency={currency} aria-label={LOAN_WORDS.charge(offer.escrow)} value={text} onChange={setText} />
      </div>
      <Text style={{ color: 'var(--d-muted)' }}>
        {LOAN_WORDS.notRecorded(offer.date, currency.dates)}
        {more > 0 && ` ${LOAN_WORDS.moreCharges(more)}`}
      </Text>
      <div className="dd-insp-actions">
        <Button type="submit" isDisabled={!valid}>
          {LOAN_WORDS.addCharge}
        </Button>
      </div>
    </form>
  );
}

function Payoff({ payoff }: { payoff: PlanPayoff }) {
  const { currency } = useView();
  if (payoff.months === null || payoff.paidOff === null)
    return <Text style={{ color: 'var(--d-warn-fg)' }}>{LOAN_WORDS.never}</Text>;
  return (
    <>
      <div className="dd-insp-line">
        <span>{LOAN_WORDS.paidOff}</span>
        <strong style={{ fontWeight: 'var(--fw-semibold)', whiteSpace: 'nowrap' }}>
          {monthAndYear(payoff.paidOff, currency.dates)}
        </strong>
      </div>
      <div className="dd-insp-line">
        <span>{LOAN_WORDS.left}</span>
        <span style={{ whiteSpace: 'nowrap' }}>{LOAN_WORDS.duration(payoff.months)}</span>
      </div>
      <div className="dd-insp-line">
        <span>{LOAN_WORDS.interest}</span>
        <Money amount={payoff.interest ?? 0} symbol />
      </div>
    </>
  );
}
