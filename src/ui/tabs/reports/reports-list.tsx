// The first page of Reports: a card for each main report, with its figures, and the rest in a list.
import { useMemo } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import {
  ages,
  CARD_MONTHS,
  flows,
  monthsBack,
  type ReportFilter,
  type ReportKind,
  spendingBreakdown,
  worth,
} from '../../../engine/budget/reports';
import { type NotePart, reportTakeaway } from '../../../engine/words/reports';
import { useOpenBudget } from '../../context';
import { CappedMoney } from '../../kit';
import { formatMonth } from '../../sheets/entry/month-range';
import { Chevron } from './chevron';
import { AgeCard, BreakdownCard, FlowCard, WorthCard } from './reflect-cards';
import { REPORT_TITLES } from './reports-pages';
import type { Reports } from './use-reports';

/**
 * Desktop's other reports, in its Reports window's order. Its Spending By Category and By Payee are one Spending report
 * here, as on the desktop (spending-page.tsx), listed by category, group or payee.
 */
const DESKTOP_REPORTS: ReportKind[] = ['spending-trends'];

/** Where a card or a row leads. */
export interface OpenReport {
  desktop: (kind: ReportKind) => void;
  /** Spending, on one month. */
  spending: (month: string) => void;
  page: (page: 'age' | 'spending' | 'trend') => void;
}

function useCards(view: BudgetView, choices: Reports['choices']) {
  const budget = useOpenBudget();
  // Each report's point in a sentence under its name on the list, read off the report as it opens (desktop's default dates);
  // a month of this year without its year.
  const takeaways = useMemo(() => {
    if (!choices) return {} as Partial<Record<ReportKind, NotePart[] | null>>;
    const opening: ReportFilter = {
      from: choices.from,
      to: choices.to,
      accounts: null,
      categories: null,
      payees: null,
    };
    return Object.fromEntries(
      DESKTOP_REPORTS.map((k) => {
        const r = budget.report(k, opening);
        return [
          k,
          r &&
            reportTakeaway(r, view.today, (m) =>
              formatMonth(m, view.currency.dates, m.slice(0, 4) !== view.today.slice(0, 4)),
            ),
        ];
      }),
    ) as Partial<Record<ReportKind, NotePart[] | null>>;
  }, [budget, view, choices]);
  // The cards' figures: this month's spending, and the last few months of the reports each card opens.
  const cards = useMemo(() => {
    if (!choices) return null;
    const now = choices.months.includes(view.today.slice(0, 7)) ? view.today.slice(0, 7) : choices.to;
    const from = [monthsBack(now, CARD_MONTHS), choices.from].sort()[1];
    const recent: ReportFilter = { from, to: now, accounts: null, categories: null, payees: null };
    const flowReport = budget.report('income-expense', recent);
    const candidates = choices.months.filter((m) => m <= now && m >= from).reverse();
    const found = candidates
      .map((m) => ({
        month: m,
        data: spendingBreakdown(
          budget.report('spending-by-category', { from: m, to: m, accounts: null, categories: null, payees: null }),
        ),
      }))
      .find((b) => b.data.total > 0);
    const spent = found?.data ?? spendingBreakdown(null);
    const spentMonth = found?.month ?? now;
    return {
      now,
      // Early in a month with nothing spent yet, the card shows the last month that spent something, named.
      breakdown: spent,
      spentMonth,
      flows: flows(flowReport),
      worth: worth(budget.report('net-worth', recent)),
      ages: ages(view.months, now),
      sentence: flowReport && reportTakeaway(flowReport, view.today, (m) => m),
    };
  }, [budget, view, choices]);
  return { takeaways, cards };
}

export function ReportsList({
  view,
  choices,
  pending,
  open,
}: {
  view: BudgetView;
  choices: Reports['choices'];
  pending: boolean;
  open: OpenReport;
}) {
  const { takeaways, cards } = useCards(view, choices);
  const money = (n: number) => view.currency.format(n);
  return (
    <>
      {cards && !pending && (
        <div className="reflect-feed">
          <BreakdownCard
            data={cards.breakdown}
            monthName={formatMonth(cards.spentMonth, view.currency.dates)}
            currency={view.currency}
            onOpen={() => open.spending(cards.spentMonth)}
          />
          <FlowCard
            flows={cards.flows}
            sentence={cards.sentence}
            current={cards.now}
            currency={view.currency}
            onOpen={() => open.desktop('income-expense')}
          />
          <WorthCard
            worth={cards.worth}
            current={cards.now}
            currency={view.currency}
            onOpen={() => open.desktop('net-worth')}
          />
          {cards.ages.some((a) => a.days !== null) && (
            <AgeCard
              ages={cards.ages}
              current={cards.now}
              dates={view.currency.dates}
              onOpen={() => open.page('age')}
            />
          )}
        </div>
      )}
      <section className="reflect-card reflect-list" aria-labelledby="more-reports">
        <span className="reflect-head" id="more-reports">
          More Reports
        </span>
        <button type="button" className="ios-row" onClick={() => open.page('spending')}>
          <span className="ios-row-label grow">Spending by Group</span>
          <Chevron />
        </button>
        <button type="button" className="ios-row" onClick={() => open.page('trend')}>
          <span className="ios-row-label grow">Budgeted vs. Spent</span>
          <Chevron />
        </button>
        {(choices || pending) && (
          <button type="button" className="ios-row" onClick={() => open.desktop('spending-trends')}>
            <span className="ios-row-text grow">
              <span className="ios-row-title">{REPORT_TITLES['spending-trends']}</span>
              {takeaways['spending-trends'] && (
                <span className="ios-row-subtitle report-takeaway">
                  {takeaways['spending-trends'].map((part, i) =>
                    typeof part === 'string' ? part : <CappedMoney key={i} text={money(part.amount)} />,
                  )}
                </span>
              )}
            </span>
            <Chevron />
          </button>
        )}
      </section>
    </>
  );
}
