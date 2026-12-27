// The reports' chart fill sheen: a slight light at the top and shade at the bottom over every filled mark, as the
// Spending report ring and the HTML bars' --dd-sheen (reports.css) have. Each chart instance gets its own gradient ids
// from useId, so two charts on one page never share a definition.
import type { ReactNode } from 'react';

/** The white light and black shade mixed into the mark's own colour; keep in step with --dd-sheen in reports.css. */
const SHEEN_LIGHT = 12;
const SHEEN_SHADE = 10;

/** A chart instance's unique gradient prefix, safe in an SVG url(#…). Pass useId() from the chart component. */
export function sheenUid(id: string): string {
  return `dd-sheen-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/** The fill value for one of a chart's sheened colours (a key of the SheenDefs colours). */
export function sheenFill(uid: string, key: string): string {
  return `url(#${uid}-${key})`;
}

/** The <defs> gradients for a chart: one vertical light-to-shade gradient per named colour. */
export function SheenDefs({ uid, colors }: { uid: string; colors: Record<string, string> }): ReactNode {
  return (
    <defs>
      {Object.entries(colors).map(([key, color]) => (
        <linearGradient key={key} id={`${uid}-${key}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: `color-mix(in srgb, white ${SHEEN_LIGHT}%, ${color})` }} />
          <stop offset="1" style={{ stopColor: `color-mix(in srgb, black ${SHEEN_SHADE}%, ${color})` }} />
        </linearGradient>
      ))}
    </defs>
  );
}
