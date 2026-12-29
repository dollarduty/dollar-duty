// The figures a report's chart draws, worked out from the report's own rows. Reading only; where they are drawn is the screens'.
// The way in: the rest of the app imports this file, never the ones beside it (test/architecture.test.ts).
export { type BalanceOverTimeData, balanceOverTimeData } from './balance-over-time';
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
export { monthly, type MonthPoint, RANKED, ranked } from './monthly';
export { type NetWorthData, netWorthData, type NetWorthPoint } from './net-worth';
export { sliceChanges, sliceTotal } from './slices';
export { type TrendData, trendData, type TrendGroup, trendItems, trendPart, trendPick } from './trends';
