// The Budget screen's number pad for a category's budgeted amount, with a Cancel (✕) button, desktop's quick budget for
// the one category (its budgeted cell's menu) as a row of amounts to fill in, and, when the category is overspent,
// desktop's choice of where the overspending goes. Above them, as on YNAB's iPhone app, the jobs done to the category
// without leaving the list: Move Money and Details (the category's screen).
import type { ReactNode } from 'react';
import type { CategoryMonth, Currency, Handling } from '../../../engine/budget/model';
import { type CellFill, onPad, typedSum } from '../../../engine/edit';
import { useDevice } from '../../context';
import { applyFreshTillKey, NumberKeys, segmented, tap } from '../../kit';

export function BudgetKeypad({
  text,
  fresh,
  currency,
  name,
  current: [, , available, overspending],
  fills,
  money,
  onChange,
  onDone,
  onCancel,
  onOverspending,
  actions = [],
}: {
  text: string;
  fresh: boolean;
  /** The budget's currency: how a typed sum reads, and its decimal places. */
  currency: Currency;
  name: string;
  current: CategoryMonth;
  /** Desktop's quick budget for the category (PLAN P.15): a tap puts the amount in the pad, Done budgets it. */
  fills: CellFill[];
  /** An amount as the screen shows it, with its currency sign as every figure on the screen has (dots while amounts are hidden). */
  money: (n: number) => string;
  onChange: (text: string) => void;
  onDone: () => void;
  onCancel: () => void;
  /** Desktop's OverspendingTooltip: where this month's overspending goes. Absent on new YNAB's rules, which have no choice. */
  onOverspending?: (handling: Handling) => void;
  /** Buttons over the pad for the category's other jobs; each one ends the edit first. */
  actions?: { label: string; icon: ReactNode; onSelect: () => void }[];
}) {
  const digits = currency.digits;
  const value = typedSum(text, onPad(currency));
  const set = (amount: number) => onChange(String(Math.round(amount * 10 ** digits) / 10 ** digits));
  const confined = overspending === 'carry';
  const { settings } = useDevice();
  const haptics = settings.prefs.get().haptics;

  return (
    <div className="keypad-body" role="dialog" aria-label={`Budget for ${name}`}>
      {actions.length > 0 && (
        <div className="keypad-actions">
          {actions.map((a) => (
            <button
              type="button"
              key={a.label}
              className="keypad-action"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (haptics) tap();
                a.onSelect();
              }}
            >
              {a.icon}
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      {available < 0 && onOverspending && (
        <div className="keypad-overspending">
          <div className="muted small">Take the overspending from next month’s</div>
          <div className="segmented" ref={segmented}>
            <button
              type="button"
              className={confined ? '' : 'on'}
              aria-pressed={!confined}
              onClick={() => confined && onOverspending('AffectsBuffer')}
            >
              Available to Budget
            </button>
            <button
              type="button"
              className={confined ? 'on' : ''}
              aria-pressed={confined}
              onClick={() => !confined && onOverspending('Confined')}
            >
              Category Balance
            </button>
          </div>
        </div>
      )}
      {fills.length > 0 && (
        <fieldset className="keypad-fills" aria-label="Fill in">
          {fills.map((f) => (
            <button
              type="button"
              key={f.kind}
              className="keypad-fill"
              aria-pressed={value !== null && currency.sign(value - f.amount) === 0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (haptics) tap();
                set(f.amount);
              }}
            >
              <span className="keypad-fill-label">{f.label}</span>
              <bdi className="keypad-fill-amount money">{money(f.amount)}</bdi>
            </button>
          ))}
        </fieldset>
      )}
      <NumberKeys
        onKey={(key) => {
          if (key !== '=')
            return onChange(applyFreshTillKey(text, fresh, key, digits, (t) => typedSum(t, onPad(currency))));
          if (value !== null) set(value);
        }}
        onDone={onDone}
        doneDisabled={value === null}
        haptics={haptics}
        maths={settings.prefs.get().mathKeys}
        gap={
          <button
            type="button"
            className="key op"
            aria-label="Cancel"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (haptics) tap();
              onCancel();
            }}
          >
            <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="currentColor" />
              <path
                className="cancel-cut"
                d="M8.5 8.5l7 7M15.5 8.5l-7 7"
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        }
      />
    </div>
  );
}
