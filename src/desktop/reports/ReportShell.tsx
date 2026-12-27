// The page every report is drawn on: its background, scroller and padding, with the report bar (months, filters, Export)
// over it when the report has one. A report draws only what is its own.
import type { PointerEvent, ReactNode } from 'react';
import type { ReportEntrance } from './motion';

export function ReportShell({
  entrance,
  bar,
  onPointerDown,
  children,
}: {
  entrance: ReportEntrance;
  bar?: ReactNode;
  onPointerDown?: (e: PointerEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  return (
    <div className="dd-spend-wrap" style={entrance.style} data-report-entering={entrance.active || undefined}>
      <div className="dd-spend-page" data-scrollbar-in-padding="" onPointerDown={onPointerDown}>
        {bar}
        {children}
      </div>
    </div>
  );
}
