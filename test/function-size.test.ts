// No function in src longer than 200 lines: one that long does several jobs, and is hard to change safely.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const LIMIT = 200;
/** The functions already longer, with their lines: each may only get shorter, and leaves the list once it is within the limit. */
const LONGER: Record<string, number> = {
  'src/desktop/accounts/TransactionRow.tsx TransactionRow': 297,
  'src/desktop/app/ImportBudget.tsx ChooseSource': 203,
  'src/desktop/app/Notifications.tsx Notifications': 222,
  'src/desktop/app/Reading.tsx Skeleton': 264,
  'src/desktop/reports/IncomeBreakdownReport.tsx IncomeBreakdownReport': 292,
  'src/desktop/reports/OutflowOverTimeReport.tsx OutflowOverTimeReport': 222,
  'src/desktop/reports/SpendingReport.tsx BarTable': 256,
  'src/desktop/reports/SpendingReport.tsx SpendingReport': 234,
  'src/engine/agent/transactions-write.ts addTransactions': 217,
  'src/engine/budget/session/session.ts createBudgets': 205,
  'src/engine/core/math-nynab.ts computeNynab': 215,
  'src/engine/import/actual-convert.ts actualToNynab': 233,
  'src/theme/derive.ts phoneTheme': 260,
  'src/ui/kit/hold-menu.tsx useHoldMenu': 202,
  'src/ui/sheets/pickers/import-budget.tsx ImportBudgetPages': 267,
  'src/ui/shell/screen.tsx Main': 223,
  'src/ui/tabs/accounts/accounts-view.tsx AccountsTab': 227,
  'src/ui/tabs/activity/activity-view.tsx ActivityTab': 260,
  'src/ui/tabs/budget/assign-sheet.tsx AssignSheet': 212,
  'src/ui/tabs/budget/budget-sheets.tsx MoveMoneySheet': 235,
  'src/ui/tabs/budget/category-transactions-sheet.tsx CategoryTransactionsSheet': 299,
};

/** Sketches, stories and made-up data aren't code the app runs. */
const files = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.stories\.|(^|\/)(stories|playground|fixtures)\//.test(f))
  .map((f) => `src/${f}`);

function longFunctions(file: string, source: string): [string, number][] {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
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
