// The register's Scheduled Transactions group, above its transactions, as YNAB web draws it (measured): a
// beige band with a calendar, the group's name and a chevron that folds it away, then each schedule desktop will enter
// (model/scheduled.ts) on a quieter band, in grey upright type, its repeat mark after its date, and a thin beige gap
// before the transactions. They are not transactions yet, so never selected and left out of running balances; clicking
// one opens it in the schedule editor. The phone's register names the group alike (scheduled-section.tsx).
import { type ComponentType, useState } from 'react';
import { flagWords, FREQUENCY_NAMES, type Scheduled } from '../../engine/budget/model';
import { useView } from '../data/context';
import { numericDate } from '../model/months';
import type { RegisterSort } from '../model/register-sort';
import { FLAG_COLORS } from '../ui/flags';
import { Money } from '../ui/Money';
import { registerColumns } from './SplitLines';
import { useColumns } from './columns';
import { MemoText } from './MemoText';
import { Icon } from '../kit';

/** Whether the group is folded, kept in this browser as YNAB keeps it across visits. */
const FOLDED = 'dd.desktop.scheduledFolded';
const readFolded = () => {
  try {
    return localStorage.getItem(FOLDED) === '1';
  } catch {
    return false;
  }
};

/**
 * The schedules in the order the register's date sort gives them: the latest date first, which is the default and what
 * any other column's sort keeps; the earliest first when the date head sorts ascending. A day's schedules keep the order
 * they came in either way (the comparison is turned round, not the list), and the list handed in is not changed.
 */
export function scheduledInOrder<T extends { schedule: Scheduled }>(items: T[], sort: RegisterSort): T[] {
  const oldestFirst = sort.key === 'date' && sort.dir === 'asc';
  return [...items].sort((a, b) => {
    const by = a.schedule.date < b.schedule.date ? -1 : a.schedule.date > b.schedule.date ? 1 : 0;
    return oldestFirst ? by : -by;
  });
}

export function ScheduledRows({
  items,
  all,
  Editor,
}: {
  items: { schedule: Scheduled; amount: number; payee: string }[];
  all: boolean;
  /** What a click on one opens. */
  Editor: ComponentType<{ schedule: Scheduled; onClose: () => void }>;
}) {
  const view = useView();
  const { currency } = view;
  const columns = useColumns();
  const [open, setOpen] = useState<Scheduled | null>(null);
  const [folded, setFolded] = useState(readFolded);
  if (!items.length) return null;
  const span = registerColumns(all, columns);
  const fold = () => {
    const next = !folded;
    setFolded(next);
    try {
      localStorage.setItem(FOLDED, next ? '1' : '0');
    } catch {
      // Folded until the page reloads.
    }
  };
  return (
    <>
      <tr className="dd-scheduled-head" onClick={fold}>
        <td />
        <td colSpan={span - 1}>
          <button
            type="button"
            aria-expanded={!folded}
            onClick={(e) => {
              e.stopPropagation();
              fold();
            }}
          >
            <Icon name="calendar-band" size={16} />
            <span>Scheduled Transactions</span>
            <Icon name={folded ? 'chevron-right' : 'chevron-down'} size={10} />
          </button>
        </td>
      </tr>
      {!folded &&
        items.map(({ schedule: s, amount, payee }) => {
          const flag = s.flag && columns.flag ? FLAG_COLORS[s.flag] : undefined;
          const sign = currency.sign(amount);
          const openIt = () => setOpen(s);
          return (
            <tr
              key={s.id}
              className="dd-scheduled"
              tabIndex={0}
              onClick={openIt}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  openIt();
                }
              }}
            >
              {/* Where a transaction's box is: no box, as a schedule is not selected. */}
              <td style={{ padding: 0, paddingInlineStart: 'calc(8px + var(--dd-edge, 0px))' }}>
                <span className="box" />
              </td>
              {/* The review mark's column: a schedule is never for review. */}
              <td className="dd-info-col" />
              {/* Its flag where a transaction's is, in the Flag column; set in the schedule's editor, so drawn, not a menu. */}
              {columns.flag && (
                <td className="dd-flag-col">
                  {flag && (
                    <span
                      className="flag"
                      role="img"
                      aria-label={flagWords(s.flag, view.flagNames)}
                      title={flagWords(s.flag, view.flagNames)}
                      style={{ color: flag }}
                    >
                      <Icon name="flag" size={16} className="dd-pennant" />
                    </span>
                  )}
                </td>
              )}
              {all && <td>{s.accountName}</td>}
              {/* Due: desktop enters it as it next opens the budget, and the phone as it next syncs. The date is written as
                the transactions' are; how often it repeats is the mark's after it (none for a one-off), as YNAB shows it. */}
              <td className="when">
                <span>{s.date <= view.today ? 'Due' : numericDate(s.date, currency.dates)}</span>
                {s.frequency !== 'Once' && (
                  <span
                    className="repeat"
                    role="img"
                    aria-label={`Repeats ${FREQUENCY_NAMES[s.frequency].toLowerCase()}`}
                    title={FREQUENCY_NAMES[s.frequency]}
                  >
                    <Icon name="repeat" size={14} />
                  </span>
                )}
              </td>
              {columns.check && <td />}
              <td>{payee}</td>
              <td>{s.category}</td>
              {columns.memo && (
                <td>
                  <MemoText memo={s.memo} />
                </td>
              )}
              <td className="num">{sign < 0 && <Money amount={-amount} symbol />}</td>
              <td className="num inflow">{sign > 0 && <Money amount={amount} symbol />}</td>
              {columns.balance && <td />}
              {columns.cleared && <td />}
            </tr>
          );
        })}
      {!folded && (
        <tr className="dd-scheduled-gap">
          <td colSpan={span} />
        </tr>
      )}
      {open && <Editor schedule={open} onClose={() => setOpen(null)} />}
    </>
  );
}
