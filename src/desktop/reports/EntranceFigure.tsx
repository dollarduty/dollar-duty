// A report entrance's count-up figure. The tween lives in this small component, so only the figure re-renders on each
// animation frame; the report body (chart, table) renders once and hands Recharts stable props for the whole entrance.
import type { ReactNode } from 'react';
import { type ReportEntrance, useEntranceTween } from './motion';

/** `format` draws the tweened amount (a Money, days, or the figure's own markup). */
export function EntranceFigure({
  value,
  entrance,
  format,
}: {
  value: number;
  entrance: ReportEntrance;
  format: (value: number) => ReactNode;
}) {
  const shown = useEntranceTween(value, entrance);
  return <>{format(shown)}</>;
}
