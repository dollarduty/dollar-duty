// No function in src longer than 200 lines: one that long does several jobs, and is hard to change safely.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const LIMIT = 200;
/** The functions already longer, with their lines: each may only get shorter, and leaves the list once it is within the limit. */
const LONGER: Record<string, number> = {
  'src/desktop/accounts/AccountPage.tsx AccountPage': 217,
  'src/desktop/accounts/ImportDialog.tsx ImportDialog': 254,
  'src/desktop/accounts/LoanPanel.tsx LoanPanel': 207,
  'src/desktop/accounts/NewTransactionCells.tsx NewTransactionCells': 229,
  'src/desktop/accounts/TransactionRow.tsx TransactionRow': 416,
  'src/desktop/accounts/use-new-transaction.ts useNewTransaction': 214,
  'src/desktop/app/BudgetChooser.tsx BudgetChooser': 225,
  'src/desktop/app/ImportBudget.tsx ChooseSource': 242,
  'src/desktop/app/Notifications.tsx Notifications': 262,
  'src/desktop/app/Reading.tsx Skeleton': 330,
  'src/desktop/app/SettingsWindow.tsx Cards': 235,
  'src/desktop/budget/BudgetedCell.tsx BudgetedCell': 212,
  'src/desktop/model/income-breakdown.ts incomeBreakdown': 219,
  'src/desktop/reports/BalanceOverTimeReport.tsx BalanceOverTimeReport': 222,
  'src/desktop/reports/IncomeBreakdownReport.tsx IncomeBreakdownReport': 370,
  'src/desktop/reports/NetWorthReport.tsx NetWorthReport': 239,
  'src/desktop/reports/OutflowOverTimeReport.tsx OutflowOverTimeReport': 287,
  'src/desktop/reports/SpendingReport.tsx BarTable': 312,
  'src/desktop/reports/SpendingReport.tsx SpendingReport': 323,
  'src/desktop/schedules/ScheduleEditor.tsx ScheduleEditor': 286,
  'src/engine/agent/reconcile.ts reconcile': 225,
  'src/engine/agent/transactions-write.ts addTransactions': 252,
  'src/engine/budget/changes/categories.ts categoryFacts': 234,
  'src/engine/budget/session/open-budget.ts openBudget': 212,
  'src/engine/budget/session/session.ts createBudgets': 221,
  'src/engine/budget/view/view.ts readBudget': 229,
  'src/engine/core/math-nynab.ts computeNynab': 255,
  'src/engine/import/actual-convert.ts actualToNynab': 354,
  'src/theme/derive.ts phoneTheme': 339,
  'src/ui/kit/hold-menu.tsx HoldMenuPanel': 205,
  'src/ui/kit/hold-menu.tsx useHoldMenu': 213,
  'src/ui/sheets/entry/use-entry.ts useEntry': 204,
  'src/ui/sheets/pickers/import-budget.tsx ImportBudgetPages': 295,
  'src/ui/shell/launch/mascot.ts drawCloseup': 221,
  'src/ui/shell/screen.tsx Main': 275,
  'src/ui/tabs/accounts/accounts-view.tsx AccountsTab': 352,
  'src/ui/tabs/accounts/import-sheet.tsx ImportSheet': 287,
  'src/ui/tabs/activity/activity-view.tsx ActivityTab': 359,
  'src/ui/tabs/budget/assign-sheet.tsx AssignSheet': 308,
  'src/ui/tabs/budget/budget-sheets.tsx MoveMoneySheet': 295,
  'src/ui/tabs/budget/budget-tab.tsx BudgetTab': 255,
  'src/ui/tabs/budget/category-transactions-sheet.tsx CategoryTransactionsSheet': 371,
  'src/ui/tabs/budget/edit-list.tsx useHandleDrag': 211,
  'src/ui/tabs/budget/gestures.ts (unnamed)': 210,
  'src/ui/tabs/budget/gestures.ts usePullToRefresh': 218,
  'src/ui/tabs/reports/spending-page.tsx SpendingReportPage': 242,
};

/** Sketches, stories and made-up data aren't code the app runs. */
const files = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.stories\.|(^|\/)(stories|playground|fixtures)\//.test(f))
  .map((f) => `src/${f}`);

function longFunctions(file: string, source: string): [string, number][] {
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: [string, number][] = [];
  const lineOf = (at: number) => parsed.getLineAndCharacterOfPosition(at).line;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      const lines = lineOf(node.end) - lineOf(node.getStart()) + 1;
      const named = node.name ?? (ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined);
      if (lines > LIMIT) found.push([`${file} ${named?.getText() ?? '(unnamed)'}`, lines]);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return found;
}

it('sees a function that is too long, and not one that fits', () => {
  const of = (lines: number) => longFunctions('a.ts', `const big = () => {\n${'  f();\n'.repeat(lines - 2)}};`);
  expect(of(LIMIT)).toEqual([]);
  expect(of(LIMIT + 1)).toEqual([['a.ts big', LIMIT + 1]]);
});

it('has no function over the limit but those listed, and none of them longer than it was', () => {
  const long = files.flatMap((f) => longFunctions(f, readFileSync(join(ROOT, f), 'utf8')));
  expect(long.filter(([name, lines]) => lines > (LONGER[name] ?? LIMIT))).toEqual([]);
  // One that got shorter keeps its gain: write its new length above, or take it off.
  expect(Object.entries(LONGER).filter(([name, lines]) => long.find(([n]) => n === name)?.[1] !== lines)).toEqual([]);
});
