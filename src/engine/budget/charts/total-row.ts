// A report's own total rows, which every chart reads.
import type { Report } from '../reports';

/** The report's total row of that name. */
export const totalRow = (r: Report, label: string) => r.rows.find((x) => x.kind === 'total' && x.label === label);
