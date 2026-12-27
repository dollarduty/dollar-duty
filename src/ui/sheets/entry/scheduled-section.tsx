// The scheduled transactions at the top of a register, as desktop lists them above an account's transactions: each
// with its next date and how often it comes, its amount written as the rows below it are. Tapping one opens it in the
// transaction sheet. In one account's register a transfer into it is signed and named for its side, as the desktop rows are
// (src/desktop/model/scheduled.ts); with no account (the Activity list) each is as its own account has it.
//
// It folds to its band, as the desktop's group does (desktop/accounts/ScheduledRows.tsx), and starts folded on the phone,
// where a screen of schedules would push the transactions off it: the band says how many are due, else when the next
// one comes. The fold is kept in this browser.
import { useState } from 'react';
import { type Currency, FREQUENCY_NAMES, type Scheduled, scheduledSide } from '../../../engine/budget/model';
import { REMINDER_WORDS } from '../../../engine/budget/view';
import { Collapse, FLAG_COLORS } from '../../kit';

const FOLDED = 'dd.phone.scheduledFolded';
const readFolded = () => {
  try {
    return localStorage.getItem(FOLDED) !== '0';
  } catch {
    return true;
  }
};

export function ScheduledSection({
  items,
  currency,
  money,
  today,
  showAccount,
  accountId,
  onOpen,
}: {
  items: Scheduled[];
  currency: Currency;
  money: (n: number) => string;
  today: string;
  showAccount?: boolean;
  accountId?: string;
  onOpen: (s: Scheduled) => void;
}) {
  const [folded, setFolded] = useState(readFolded);
  if (!items.length) return null;
  const fold = () => {
    setFolded(!folded);
    try {
      localStorage.setItem(FOLDED, folded ? '0' : '1');
    } catch {
      // Folded so until the page reloads.
    }
  };
  const due = items.filter((s) => s.date <= today).length;
  const next = items.reduce((a, b) => (b.date < a.date ? b : a)).date;
  return (
    <section className="ios-section scheduled-section">
      <button type="button" className="acct-group" data-press aria-expanded={!folded} onClick={fold}>
        <svg
          className={`rtl-mirror chevron ${folded ? 'closed' : ''}`}
          viewBox="0 0 24 24"
          width="16"
          height="16"
          aria-hidden="true"
        >
          <path
            d="M6 9l6 6 6-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="acct-group-name">Scheduled Transactions</span>
        <span className={`acct-group-sum scheduled-when ${due ? 'due' : ''}`}>
          {due ? `${due} due` : `Next ${currency.date(next)}`}
        </span>
      </button>
      <Collapse open={!folded}>
        <div className="ios-group">
          {items.map((s) => {
            // A transfer into this account names the account it comes from, its amount this side's.
            const { payee, amount } = accountId ? scheduledSide(s, accountId) : s;
            return (
              <button type="button" key={s.id} className="ios-row reg-row scheduled-row" onClick={() => onOpen(s)}>
                <div className="tx-main">
                  <div className="tx-payee">
                    {s.flag && <span className="flag-dot" style={{ background: FLAG_COLORS[s.flag] }} />}
                    {payee || 'No payee'}
                  </div>
                  <div className="tx-detail">
                    {/* Due: desktop enters it as it next opens the budget, and the phone as it next syncs; a reminder waits for the person. */}
                    {s.date <= today ? 'Due' : currency.date(s.date)} · {FREQUENCY_NAMES[s.frequency]}
                    {s.remind ? ` · ${REMINDER_WORDS.mark}` : ''}
                    {s.category ? ` · ${s.category}` : ''}
                  </div>
                </div>
                <div className="spend-end">
                  <div className={`amount ${currency.sign(amount) > 0 ? 'inflow' : ''}`}>
                    <span className="money">{money(amount)}</span>
                  </div>
                  {showAccount && <div className="tx-detail">{s.accountName}</div>}
                </div>
              </button>
            );
          })}
        </div>
      </Collapse>
    </section>
  );
}
