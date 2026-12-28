// A split's lines, as desktop's split editor enters them: each with a category, an amount and a memo, and maybe a payee of its own or another
// account it transfers to. The amount on top is the transaction's; the footer says what is left to assign, and one
// line left blank takes it.
import { useMoneyWords } from '../../context/hide-amounts';
import type { Account, Category } from '../../../engine/budget/model';
import { Section } from '../../kit';
import type { EntryAction, FormLine, Lists } from './entry-form';

export function SplitPage({
  lines,
  payees,
  payee,
  amounts,
  remaining,
  total,
  categories,
  accounts,
  accountId,
  currency,
  dispatch,
  onUnsplit,
}: {
  lines: FormLine[];
  /** Each line's own payee, '' for none; and the transaction's, which the others go by. */
  payees: string[];
  payee: string;
  /** What each line comes to, a blank one included; NaN where it can't be told yet. */
  amounts: number[];
  remaining: number;
  /** The transaction's amount, negative for money out. */
  total: number;
  categories: Category[];
  accounts: Account[];
  /** The split's own account. */
  accountId: string;
  currency: Lists['currency'];
  dispatch: (a: EntryAction) => void;
  onUnsplit: () => void;
}) {
  const money = useMoneyWords((n) => currency.format(n));
  const nameOf = (id: string) => categories.find((c) => c.id === id)?.name;
  const accountOf = (id: string | undefined) => (id ? accounts.find((a) => a.id === id) : undefined);
  const onBudget = accounts.find((a) => a.id === accountId)?.onBudget !== false;
  return (
    <div className="ios-page-body">
      {lines.map((l, i) => {
        const label = `Line ${i + 1}`;
        const rest = l.amountText.trim() === '' && Number.isFinite(amounts[i]);
        const to = accountOf(l.transferTo);
        // A transfer line has a category only when its money leaves the budget, as a transfer does.
        const needsCategory = !to || (onBudget && !to.onBudget);
        return (
          // New lines have no id yet; keyed by place, as the fields are controlled.
          <Section key={i} title={label}>
            {!to && (
              <button type="button" className="ios-row" onClick={() => dispatch({ type: 'editLinePayee', index: i })}>
                <span className="ios-row-label">Payee</span>
                <span className={payees[i] || !payee ? 'ios-row-value' : 'ios-row-value unset'}>
                  <bdi>{payees[i] || payee || 'None'}</bdi>
                </span>
                <Chevron />
              </button>
            )}
            <button type="button" className="ios-row" onClick={() => dispatch({ type: 'editLineTo', index: i })}>
              <span className="ios-row-label">Transfer To</span>
              <span className="ios-row-value">{to?.name ?? 'None'}</span>
              <Chevron />
            </button>
            {needsCategory && (
              <button
                type="button"
                className="ios-row"
                onClick={() => dispatch({ type: 'editLineCategory', index: i })}
              >
                <span className="ios-row-label">Category</span>
                <span className="ios-row-value">{nameOf(l.categoryId) ?? 'None'}</span>
                <Chevron />
              </button>
            )}
            <div className="ios-row">
              {/* iOS's own menu, over the direction only, so a tap on the amount types into it. */}
              <span className="split-sign">
                {l.inflow ? 'Inflow' : 'Outflow'}
                <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
                  <path
                    d="M8 9l4-4 4 4M8 15l4 4 4-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <select
                  className="ios-overlay-select"
                  aria-label={`${label} direction`}
                  value={l.inflow ? 'in' : 'out'}
                  onChange={(e) =>
                    dispatch({ type: 'line', index: i, set: { inflow: e.currentTarget.value === 'in' } })
                  }
                >
                  <option value="out">Outflow</option>
                  <option value="in">Inflow</option>
                </select>
              </span>
              <input
                className="ios-field split-amount"
                inputMode="decimal"
                value={l.amountText}
                placeholder={rest ? currency.plain(Math.abs(amounts[i])) : '0'}
                aria-label={`${label} amount`}
                onInput={(e) => dispatch({ type: 'line', index: i, set: { amountText: e.currentTarget.value } })}
              />
            </div>
            <label className="ios-row">
              <input
                className="ios-field"
                value={l.memo}
                placeholder="Memo"
                aria-label={`${label} memo`}
                enterKeyHint="done"
                onInput={(e) => dispatch({ type: 'line', index: i, set: { memo: e.currentTarget.value } })}
              />
            </label>
            {lines.length > 1 && (
              <button
                type="button"
                className="ios-row destructive"
                onClick={() => dispatch({ type: 'removeLine', index: i })}
              >
                Remove {label}
              </button>
            )}
          </Section>
        );
      })}
      <Section>
        <button type="button" className="ios-row tinted" onClick={() => dispatch({ type: 'addLine' })}>
          Add Line
        </button>
      </Section>
      <p className="ios-section-footer" role="status">
        {!Number.isFinite(remaining)
          ? 'Enter the amount first.'
          : remaining === 0
            ? 'All of the amount is assigned.'
            : `${money(Math.abs(remaining))} ${Math.sign(remaining) === Math.sign(total) ? 'left to assign' : 'more than the amount'}.`}
      </p>
      <Section>
        <button type="button" className="ios-row tinted" onClick={onUnsplit}>
          Don’t Split
        </button>
      </Section>
    </div>
  );
}

function Chevron() {
  return (
    <svg className="rtl-mirror ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        d="M9 4.5l7.5 7.5L9 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
