// Two of the phone's own reports: where a month's money went, group by group, and one category's budgeted against spent.
import type { BudgetView } from '../../../engine/budget/session';
import { budgetedVsSpent, type GroupSpending, type MonthPair, spendingByGroup } from '../../../engine/budget/reports';
import type { Category } from '../../../engine/budget/model';
import { CappedMoney, Section } from '../../kit';
import { formatMonth } from '../../sheets/entry/month-range';
import { Chevron } from './chevron';

/** How many months the budgeted-vs-spent chart shows. */
const TREND_MONTHS = 12;

export function SpendingPage({
  view,
  month,
  onMonth,
  money,
}: {
  view: BudgetView;
  month: string;
  onMonth: (m: string) => void;
  money: (n: number) => string;
}) {
  const at = view.months.findIndex((m) => m.month === month);
  const groups = at < 0 ? [] : spendingByGroup(view.categories, view.months[at]);
  const total = groups.reduce((sum, g) => sum + g.spent, 0);
  const step = (by: number) => {
    const next = view.months[at + by];
    if (next) onMonth(next.month);
  };
  return (
    <div className="ios-page-body">
      <div className="report-month">
        <button
          type="button"
          className="report-step"
          aria-label="Previous Month"
          disabled={at <= 0}
          onClick={() => step(-1)}
        >
          <svg className="rtl-mirror" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M15 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div>
          <div className="report-month-name">{formatMonth(month, view.currency.dates)}</div>
          <div className="report-total">
            <CappedMoney text={money(total)} /> spent
          </div>
        </div>
        <button
          type="button"
          className="report-step"
          aria-label="Next Month"
          disabled={at < 0 || at >= view.months.length - 1}
          onClick={() => step(1)}
        >
          <svg className="rtl-mirror" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M9 5l7 7-7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="ios-footnote">Nothing was spent this month.</p>
      ) : (
        <SpendingChart groups={groups} money={money} />
      )}
      {groups.map((g) => (
        <Section key={g.group} title={g.group}>
          {g.categories.map((c) => (
            <div className="ios-row figure-row" key={c.id}>
              <span className="ios-row-label grow">{c.name}</span>
              <span className="ios-row-value figure">
                <CappedMoney text={money(c.spent)} />
              </span>
            </div>
          ))}
        </Section>
      ))}
    </div>
  );
}

/** One bar per group, longest first, each with its name and amount above it. */
function SpendingChart({ groups, money }: { groups: GroupSpending[]; money: (n: number) => string }) {
  const width = 320;
  const row = 40;
  const most = groups[0].spent;
  return (
    <svg
      className="report-chart"
      viewBox={`0 0 ${width} ${groups.length * row}`}
      role="img"
      aria-label="Spending by group"
    >
      {groups.map((g, i) => (
        <g key={g.group} transform={`translate(0 ${i * row})`}>
          <text x="0" y="14" className="report-label">
            {g.group}
          </text>
          <text x={width} y="14" className="report-amount money" textAnchor="end">
            {money(g.spent)}
          </text>
          <rect x="0" y="22" width={width} height="10" rx="5" className="report-track" />
          <rect
            x="0"
            y="22"
            width={Math.max(10, (g.spent / most) * width)}
            height="10"
            rx="5"
            className="report-spent"
          />
        </g>
      ))}
    </svg>
  );
}

/**
 * Two columns a month, budgeted and spent; a month that spent more than it budgeted draws its spent column in red.
 * The list under the chart leaves out months with neither.
 */
function TrendReport({ pairs, dates, money }: { pairs: MonthPair[]; dates: string; money: (n: number) => string }) {
  const width = 320;
  const height = 160;
  const axis = 18;
  const most = Math.max(1, ...pairs.flatMap((p) => [p.budgeted, p.spent]));
  const slot = width / Math.max(pairs.length, 1);
  const bar = Math.min(10, slot / 3);
  const tall = (n: number) => (Math.max(0, n) / most) * (height - axis);
  const letter = (m: string) => new Intl.DateTimeFormat(dates, { month: 'narrow' }).format(new Date(`${m}-01T00:00`));
  return (
    <>
      <svg
        className="report-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Budgeted and spent by month"
      >
        {pairs.map((p, i) => {
          const x = i * slot + slot / 2;
          return (
            <g key={p.month}>
              <rect
                x={x - bar}
                y={height - axis - tall(p.budgeted)}
                width={bar - 1}
                height={tall(p.budgeted)}
                className="report-budgeted"
              />
              <rect
                x={x}
                y={height - axis - tall(p.spent)}
                width={bar - 1}
                height={tall(p.spent)}
                className={p.spent > p.budgeted ? 'report-over' : 'report-spent'}
              />
              <text x={x} y={height - 4} className="report-axis" textAnchor="middle">
                {letter(p.month)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="report-legend">
        <span>
          <i className="report-key report-budgeted" /> Budgeted
        </span>
        <span>
          <i className="report-key report-spent" /> Spent
        </span>
      </div>
      <Section>
        {[...pairs]
          .reverse()
          .filter((p) => p.budgeted || p.spent)
          .map((p) => (
            <div className="ios-row figure-row figure-pair" key={p.month}>
              <span className="ios-row-label grow">{formatMonth(p.month, dates)}</span>
              <span className={`ios-row-value figure ${p.spent > p.budgeted ? 'report-over-text' : ''}`}>
                <CappedMoney text={money(p.spent)} /> of <CappedMoney text={money(p.budgeted)} />
              </span>
            </div>
          ))}
      </Section>
    </>
  );
}

export function TrendPage({
  view,
  month,
  category,
  money,
  onCategory,
}: {
  view: BudgetView;
  month: string;
  category: Category | undefined;
  money: (n: number) => string;
  onCategory: () => void;
}) {
  return (
    <div className="ios-page-body">
      <Section>
        <button type="button" className="ios-row" onClick={onCategory}>
          <span className="ios-row-label grow">Category</span>
          <span className="ios-row-value">{category?.name ?? 'None'}</span>
          <Chevron />
        </button>
      </Section>
      {category && (
        <TrendReport
          pairs={budgetedVsSpent(view.months, category.id, month, TREND_MONTHS)}
          dates={view.currency.dates}
          money={money}
        />
      )}
    </div>
  );
}
