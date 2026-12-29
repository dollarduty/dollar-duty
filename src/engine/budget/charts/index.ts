// The figures a report's chart draws, worked out from the report's own rows. Reading only; where they are drawn is the screens'.
// The way in: the rest of the app imports this file, never the ones beside it (test/architecture.test.ts).
export {
  type BreakdownColumn,
  type BreakdownLink,
  type BreakdownNode,
  foldBreakdown,
  INCOME_BREAKDOWN_DEFAULTS,
  type IncomeBreakdown,
  incomeBreakdown,
  type IncomeBreakdownOptions,
  itemsBehind,
  nodeOfLink,
  otherPick,
} from './income-breakdown';
