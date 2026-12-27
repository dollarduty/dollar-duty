// What both views' import progress line counts.
import type { ImportProgress } from '../import';

/** The items done and the stage's total, as written after its label. Null when the stage is worded by its label alone. */
export function importProgressCounts(progress: ImportProgress): { current: string; total: string } | null {
  if (progress.stage === 'checking' || progress.total === 0) return null;
  return { current: progress.current.toLocaleString(), total: progress.total.toLocaleString() };
}
