// A loan's details and its payoff, as the desktop's Loan panel shows them (desktop/accounts/LoanPanel.tsx), in the
// same words (LOAN_WORDS). The details are kept beside the budget (sync/entries-file.ts), never in YNAB 4's files; the
// extra payment is a what-if, never saved, and the payoff answers as it is typed.
import { useRef, useState } from 'react';
import { type Account, type Currency, type LoanTerms, setOnDay } from '../../../engine/budget/model';
import type { Change } from '../../../engine/budget/changes';
import {
  LOAN_WORDS,
  loanCharge,
  type LoanOffer,
  loanOffers,
  loanPlan,
  type PlanPayoff,
  typedRate,
} from '../../../engine/budget/plan';
import type { OpenBudget } from '../../../engine/budget/session';
import { editText, typedAmount } from '../../../engine/edit';
import { failureWords } from '../../../engine/words/problem';
import { CloseButton, ConfirmButton, type IosSheet, Section, useElementEvent } from '../../kit';

const EMPTY: LoanTerms = { kind: 'other', rates: {}, payments: {}, escrow: {} };

export function LoanSheet({
  account,
  loans,
  today,
  currency,
  onSave,
  onCharge,
  onClose,
}: {
  account: Account;
  loans: Record<string, LoanTerms>;
  today: string;
  currency: Currency;
  onSave: OpenBudget['setLoan'];
  onCharge: (c: Change) => unknown;
  onClose: () => void;
}) {
  const terms = loans[account.id] ?? { ...EMPTY, kind: account.type === 'Mortgage' ? 'mortgage' : 'other' };
  const now = loanPlan(terms, account.balance, today, 0, currency.digits);
  const shown = (n: number) => (n ? editText(n, currency) : '');
  const [rate, setRate] = useState(now.rate ? String(now.rate) : '');
  const [payment, setPayment] = useState(shown(now.payment));
  const [escrow, setEscrow] = useState(shown(now.escrow));
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);

  const amount = (t: string) => (t.trim() ? typedAmount(t, currency) : 0);
  const typed = { rate: typedRate(rate), payment: amount(payment), escrow: amount(escrow), extra: amount(extra) };
  const edited: LoanTerms | null =
    typed.rate !== null && typed.payment !== null && typed.escrow !== null
      ? {
          ...terms,
          rates: setOnDay(terms.rates, today, typed.rate),
          payments: setOnDay(terms.payments, today, typed.payment),
          escrow: setOnDay(terms.escrow, today, typed.escrow),
        }
      : null;
  const changed =
    edited !== null &&
    (edited.rates !== terms.rates || edited.payments !== terms.payments || edited.escrow !== terms.escrow);
  const plan =
    edited && typed.extra !== null ? loanPlan(edited, account.balance, today, typed.extra, currency.digits) : null;

  const offers = loanOffers(account, loans[account.id], today, currency.digits);

  const save = async () => {
    if (!edited) return;
    setBusy(true);
    setProblem('');
    try {
      await onSave(account.id, edited);
      sheet.current?.close();
    } catch (e) {
      setProblem(failureWords(e));
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, text: string, set: (t: string) => void, placeholder: string, invalid: boolean) => (
    <label className="ios-row">
      <span className="ios-row-label grow">{label}</span>
      <input
        className="ios-field loan-field"
        inputMode="decimal"
        dir="ltr"
        value={text}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={invalid || undefined}
        enterKeyHint="done"
        onInput={(e) => set(e.currentTarget.value)}
      />
    </label>
  );

  return (
    <ios-sheet ref={sheet} label={LOAN_WORDS.title}>
      <ios-nav-stack>
        <CloseButton />
        <ConfirmButton label="Save" disabled={!changed || busy} onClick={() => void save()} />
        <ios-page heading={LOAN_WORDS.title}>
          <div className="ios-page-body">
            <Section title={`${LOAN_WORDS.kind[terms.kind]} · ${account.name}`}>
              {field(LOAN_WORDS.rate, rate, setRate, '0%', typed.rate === null)}
              {field(LOAN_WORDS.payment, payment, setPayment, currency.plain(0), typed.payment === null)}
              {field(LOAN_WORDS.escrow, escrow, setEscrow, currency.plain(0), typed.escrow === null)}
            </Section>
            {problem && (
              <p className="entry-save-error" role="alert">
                {problem}
              </p>
            )}
            {offers[0] && (
              <Charge
                key={offers[0].payment}
                offer={offers[0]}
                more={offers.length - 1}
                currency={currency}
                onCharge={onCharge}
              />
            )}
            {!plan?.payment ? (
              <p className="ios-section-footer">{LOAN_WORDS.noTerms}</p>
            ) : (
              <>
                <Payoff payoff={plan.withExtra} currency={currency} />
                <Section>{field(LOAN_WORDS.extra, extra, setExtra, currency.plain(0), typed.extra === null)}</Section>
                {plan.saved && plan.saved.months + plan.saved.interest > 0 && (
                  <p className="ios-section-footer" role="status">
                    Saves <span className="money">{currency.format(plan.saved.interest)}</span> in interest and{' '}
                    {LOAN_WORDS.duration(plan.saved.months)}.
                  </p>
                )}
              </>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}

/** The interest and escrow of the oldest payment without them, prefilled and written only by Add; the next follows it. */
function Charge({
  offer,
  more,
  currency,
  onCharge,
}: {
  offer: LoanOffer;
  more: number;
  currency: Currency;
  onCharge: (c: Change) => unknown;
}) {
  const [text, setText] = useState(editText(offer.amount, currency));
  const amount = typedAmount(text, currency);
  const valid = amount !== null && currency.sign(amount) > 0;
  const label = LOAN_WORDS.charge(offer.escrow);
  return (
    <>
      <Section>
        <label className="ios-row">
          <span className="ios-row-label grow">{label}</span>
          <input
            className="ios-field loan-field"
            inputMode="decimal"
            dir="ltr"
            value={text}
            aria-label={label}
            aria-invalid={!valid || undefined}
            enterKeyHint="done"
            onInput={(e) => setText(e.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          className="ios-row tinted"
          disabled={!valid}
          onClick={() => valid && onCharge(loanCharge(offer, amount))}
        >
          {LOAN_WORDS.addCharge}
        </button>
      </Section>
      <p className="ios-section-footer">
        {LOAN_WORDS.notRecorded(offer.date, currency.dates)}
        {more > 0 && ` ${LOAN_WORDS.moreCharges(more)}`}
      </p>
    </>
  );
}

function Payoff({ payoff, currency }: { payoff: PlanPayoff; currency: Currency }) {
  if (payoff.months === null || payoff.paidOff === null)
    return <p className="ios-section-footer entry-save-error">{LOAN_WORDS.never}</p>;
  const [y, m] = payoff.paidOff.split('-').map(Number);
  const month = new Intl.DateTimeFormat(currency.dates, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    Date.UTC(y, m - 1, 1),
  );
  return (
    <Section>
      <div className="ios-row">
        <span className="ios-row-label grow">{LOAN_WORDS.paidOff}</span>
        <span className="ios-row-value">{month}</span>
      </div>
      <div className="ios-row">
        <span className="ios-row-label grow">{LOAN_WORDS.left}</span>
        <span className="ios-row-value">{LOAN_WORDS.duration(payoff.months)}</span>
      </div>
      <div className="ios-row">
        <span className="ios-row-label grow">{LOAN_WORDS.interest}</span>
        <span className="ios-row-value">
          <span className="money">{currency.format(payoff.interest ?? 0)}</span>
        </span>
      </div>
    </Section>
  );
}
