// What each report filter's row offers (engine/budget/reports/report-filter.ts has what a list filter says and how a tap
// changes it). The dates are DateSelectorTooltip's,
// shared with the registers (src/ui/sheets/entry/month-range.tsx).
import type { ReportChoices, ReportKind } from '../../../engine/budget/reports';

export { type DatePreset, datePresets, datesLabel, reportPresets, stepRange } from '../../sheets/entry/month-range';

/** The accounts a report can be narrowed to: Net Worth's are every account, the others' the budget's own. */
export const reportAccounts = (choices: ReportChoices, kind: ReportKind) =>
  choices.accounts.filter((a) => kind === 'net-worth' || a.onBudget);
