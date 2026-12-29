// Desktop's Quick Budget for a whole month (MonthColumnTitle's menu), opened from the Budget screen's "…" menu: fill
// every empty budget cell with one of its amounts, or budget 0 for every category, each asked first as desktop asks.
import { useMoneyWords } from '../../context/hide-amounts';
import { useMemo, useRef, useState } from 'react';
import { addMonths } from '../../../engine/budget/model';
import {
  type AutoAssignOption,
  autoAssignInputs,
  autoAssignMonthLabel,
  autoAssignOptions,
  autoAssignQuestion,
  fromMonths,
  historyMonths,
  type QuickBudget,
  TARGET_WORDS,
} from '../../../engine/budget/plan';
import type { BudgetView, Saved } from '../../../engine/budget/session';
import type { Change } from '../../../engine/budget/changes';
import { addUp } from '../../../engine/budget/totals';
import { autoAssignChange, quickBudgetChange, underfundedChange } from '../../../engine/edit';
import { failureWords } from '../../../engine/words/problem';
import { ActionSheet, type IosSheet, Section, useElementEvent, CloseButton } from '../../kit';
import { formatMonth } from './months';

type SheetView = Pick<BudgetView, 'months' | 'currency' | 'today'> &
  Partial<Pick<BudgetView, 'rules' | 'categories' | 'accounts'>>;

export function QuickBudgetSheet(props: {
  view: SheetView;
  month: string;
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  return props.view.rules === 'nynab' ? <AutoAssignSheet {...props} /> : <YnabQuickBudgetSheet {...props} />;
}

/** New YNAB's Auto-Assign for the month, in place of Quick Budget on a budget kept on new YNAB's rules, worded as desktop's. */
function AutoAssignSheet({
  view,
  month,
  onChange,
  onClose,
}: {
  view: SheetView;
  month: string;
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [asking, setAsking] = useState<AutoAssignOption | null>(null);
  const [problem, setProblem] = useState('');
  const named = (m: string) => formatMonth(m, view.currency.dates);
  const moneyWords = useMoneyWords(view.currency.format);
  const options = useMemo(
    () =>
      autoAssignOptions(
        autoAssignInputs(
          {
            months: view.months,
            categories: view.categories ?? [],
            accounts: view.accounts ?? [],
            rules: 'nynab',
            currency: view.currency,
          },
          month,
        ),
      ),
    [view.months, view.categories, view.accounts, view.currency, month],
  );
  const row = (o: AutoAssignOption) => (
    <button
      type="button"
      key={o.kind}
      className="ios-row tinted"
      disabled={!Object.keys(o.assign).length}
      onClick={() => setAsking(o)}
    >
      <span className="ios-row-label">{autoAssignMonthLabel(o.kind)}</span>
      <span className="ios-row-value money">{view.currency.format(o.figure)}</span>
    </button>
  );
  return (
    <ios-sheet ref={sheet} label="Auto-Assign">
      <ios-nav-stack>
        <CloseButton />
        <ios-page heading="Auto-Assign">
          <div className="ios-page-body">
            <Section title={`Auto-Assign in ${named(month)}`}>
              {options.filter((o) => o.kind !== 'reset-available' && o.kind !== 'reset-assigned').map(row)}
            </Section>
            <Section title="Reset">
              {options.filter((o) => o.kind === 'reset-available' || o.kind === 'reset-assigned').map(row)}
            </Section>
            {problem && (
              <p className="entry-save-error" role="alert">
                {problem}
              </p>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
      <ActionSheet
        open={asking !== null}
        title={asking ? autoAssignQuestion(asking, named(month), named(addMonths(month, -1)), moneyWords) : undefined}
        action={asking ? autoAssignMonthLabel(asking.kind) : ''}
        onAction={() => {
          const c = asking && autoAssignChange(asking, month);
          if (c) {
            const saved = onChange(c);
            if (saved?.saved === false) {
              setProblem(failureWords(saved.problem));
              setAsking(null);
              return;
            }
          }
          setProblem('');
          setAsking(null);
          sheet.current?.close();
        }}
        onCancel={() => setAsking(null)}
      />
    </ios-sheet>
  );
}

function YnabQuickBudgetSheet({
  view,
  month,
  onChange,
  onClose,
}: {
  view: SheetView;
  month: string;
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [asking, setAsking] = useState<QuickBudget | 'underfunded' | null>(null);
  const [problem, setProblem] = useState('');
  const zero = view.currency.plain(0);
  const named = (m: string) => formatMonth(m, view.currency.dates);
  const moneyWords = useMoneyWords(view.currency.format);
  const history = useMemo(
    () => historyMonths(fromMonths(view.months, view.currency.digits), month, view.today),
    [view.months, view.currency, month, view.today],
  );

  // The averages are offered only with the months to work them out.
  const fills: { kind: QuickBudget; label: string }[] = [
    { kind: 'budgeted-last-month', label: 'Budget values used last month' },
    { kind: 'outflows-last-month', label: 'Outflows last month' },
    ...(history > 1
      ? [{ kind: 'average' as const, label: `Average outflows for the last ${Math.min(3, history)} months` }]
      : []),
    ...(history > 3
      ? [
          {
            kind: 'average-year' as const,
            label: `Average outflows for the last year${history === 12 ? '' : ` (only ${history} months available)`}`,
          },
        ]
      : []),
    { kind: 'scheduled', label: 'Total scheduled outflows this month' },
    { kind: 'balance-to-zero', label: `Balance to ${zero}` },
  ];
  // Desktop's question for each.
  // New YNAB's Auto-Assign Underfunded, first as desktop lists it: what every target still short this month needs.
  const shown = view.months.find((m) => m.month === month);
  const underfunded = shown ? underfundedChange(shown) : null;
  const shortBy = underfunded && 'underfunded' in underfunded ? Object.values(underfunded.underfunded) : [];
  const shortSum = addUp(shortBy, view.currency.digits);
  const shortTotal = view.currency.format(shortSum);
  const question = (kind: QuickBudget | 'underfunded'): string => {
    switch (kind) {
      case 'underfunded':
        return TARGET_WORDS.fillQuestion(shortBy.length, named(month), moneyWords(shortSum));
      case 'budgeted-last-month':
        return `Fill in empty budget cells with the amounts budgeted in ${named(addMonths(month, -1))}?`;
      case 'outflows-last-month':
        return `Fill in empty budget cells with the outflows from ${named(addMonths(month, -1))}?`;
      case 'average':
        return `Fill in empty budget cells with average outflows for the last ${Math.min(3, history)} months?`;
      case 'average-year':
        return 'Fill in empty budget cells with average outflows for the last year?';
      case 'scheduled':
        return `Fill in empty budget cells with the total scheduled outflows for ${named(month)}?`;
      case 'balance-to-zero':
        return 'Fill in empty budget cells to bring the category balance to 0?';
      case 'zero':
        return `Budget ${zero} for every category this month? This replaces every budgeted amount in ${named(month)}.`;
    }
  };
  const fill = (quickBudget: QuickBudget | 'underfunded') => {
    const c = quickBudget === 'underfunded' ? underfunded : quickBudgetChange(quickBudget, month, view.today);
    if (c) {
      const saved = onChange(c);
      if (saved?.saved === false) {
        setProblem(failureWords(saved.problem));
        setAsking(null);
        return;
      }
    }
    setProblem('');
    setAsking(null);
    sheet.current?.close();
  };

  return (
    <ios-sheet ref={sheet} label="Quick Budget">
      <ios-nav-stack>
        <CloseButton />
        <ios-page heading="Quick Budget">
          <div className="ios-page-body">
            {shortBy.length > 0 && (
              <Section title={`Targets in ${named(month)}`}>
                <button type="button" className="ios-row tinted" onClick={() => setAsking('underfunded')}>
                  <span className="ios-row-label">{TARGET_WORDS.fill}</span>
                  <span className="ios-row-value money">{shortTotal}</span>
                </button>
              </Section>
            )}
            <Section title={`Fill in all empty budget cells in ${named(month)} with`}>
              {fills.map((f) => (
                <button type="button" key={f.kind} className="ios-row tinted" onClick={() => setAsking(f.kind)}>
                  {f.label}
                </button>
              ))}
            </Section>
            <Section title="Fill in all budget cells with">
              <button type="button" className="ios-row destructive" onClick={() => setAsking('zero')}>
                {zero} (zero all budgeted amounts for this month)
              </button>
            </Section>
            {problem && (
              <p className="entry-save-error" role="alert">
                {problem}
              </p>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
      <ActionSheet
        open={asking !== null}
        title={asking ? question(asking) : undefined}
        action={
          asking === 'zero'
            ? `Budget ${zero} for every category`
            : asking === 'underfunded'
              ? `Budget ${shortTotal}`
              : 'Fill in empty budget cells'
        }
        onAction={() => asking && fill(asking)}
        onCancel={() => setAsking(null)}
      />
    </ios-sheet>
  );
}
