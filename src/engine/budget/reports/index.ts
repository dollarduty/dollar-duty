// The reports, their filters and months, and what is exported from them. Reading only.
// The way in: the rest of the app imports this file, never the ones beside it (test/architecture.test.ts).
export { type DatePreset, datePresets, datesLabel, formatMonth, formatShortMonth, monthsOf, presetOf, reportPresets, shortMonthWord, stepRange } from './date-presets';
export { exportBudget, type ExportFile, type ExportKind, type ExportView } from './export';
export { budgetedVsSpent, type GroupSpending, type MonthPair, spendingByGroup } from './month-spending';
export { outflowOverTime } from './outflow-over-time';
export { ages, type Breakdown, CARD_MONTHS, flows, type MonthFlow, monthsBack, type MonthWorth, niceCeiling, spendingBreakdown, worth } from './reflect';
export { type Excluded, excludedFrom, excludeRow, includeAll, includeRow, isPayee, isRowExcluded, listKey, listLabel, payeeItems, toggleAll, toggleShown } from './report-filter';
export { buildReport, exportReport, type FilterList, INCOME_SOURCES, type ItemisedReport, type Report, REPORT_NAMES, reportChoices, type ReportChoices, type ReportFilter, type ReportItem, reportItems, type ReportKind, type ReportRow, shows } from './reports';
export { arrange, budgetedFor, budgetedOf, byDay, changeOf, type Compare, daysCounted, type Figure, figures, isLastDay, type Lens, type LensRow, lensRows, linesOf, movedBy, type Period, rangeMonths, type SliceLine, sliceLines, type Sort, totalFigure, transactionsOf } from './spending';
