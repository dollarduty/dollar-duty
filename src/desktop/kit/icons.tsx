// The desktop's icons: simple line glyphs on a 24-unit grid, drawn in currentColor so they take the text's colour (and
// the system's in forced colours). Our own drawings, so nothing here is borrowed. A part with an `i-` class is one that
// moves while the icon plays (ui/play-icon.ts; kit.css, [data-play]).
import type { CSSProperties, ReactNode } from 'react';

const GLYPHS = {
  close: <path d="M6 6l12 12M18 6L6 18" />,
  caret: <path d="M3 6.5h18l-9 12z" fill="currentColor" stroke="none" />,
  'chevron-left': <path d="M15 5l-7 7 7 7" />,
  'chevron-right': <path d="M9 5l7 7-7 7" />,
  'chevron-down': <path d="M5 9l7 7 7-7" />,
  // Up and down: a month above or below the average in Spending Trends.
  'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
  'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  // A chevron in a ring: the month's previous and next, as YNAB's are, told apart from the bare Back and Forward chevrons.
  'chevron-left-circle': (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M13.5 8.5l-3.5 3.5 3.5 3.5" />
    </>
  ),
  'chevron-right-circle': (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M10.5 8.5l3.5 3.5-3.5 3.5" />
    </>
  ),
  search: (
    <>
      <circle className="i-lens" cx="11" cy="11" r="7" />
      <path d="M20.5 20.5l-4.5-4.5" />
    </>
  ),
  add: <path d="M12 5v14M5 12h14" />,
  // YNAB 4's Expand all and Collapse all: a list, with an arrow down (open every group) or up (shut every group).
  'expand-all': <path d="M3.5 6h1M8 6h6M3.5 12h1M8 12h6M3.5 18h1M8 18h6M19 4.5v15M16 16.5l3 3 3-3" />,
  'collapse-all': <path d="M3.5 6h1M8 6h6M3.5 12h1M8 12h6M3.5 18h1M8 18h6M19 19.5v-15M16 7.5l3-3 3 3" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" />
    </>
  ),
  budget: (
    <>
      <rect x="3" y="6" width="18" height="14" rx="2.5" />
      <path d="M3 10h18" />
      <path className="i-clasp" d="M16 15h2" />
      <path className="i-note" d="M7 3.5h10" />
    </>
  ),
  // A folder and a tick: Open a budget's folders, and the budget that is open.
  folder: (
    <path d="M3 7.5A2.5 2.5 0 015.5 5h3.6l2 2h7.4A2.5 2.5 0 0121 9.5v8a2.5 2.5 0 01-2.5 2.5h-13A2.5 2.5 0 013 17.5z" />
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  payees: (
    <>
      <circle className="i-head" cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M18 14.4c2.1.7 3.5 2.6 3.5 5.6" />
      <path className="i-head i-second" d="M16 4.6a3.5 3.5 0 010 6.8" />
    </>
  ),
  // A bank card: All accounts, in the sidebar.
  accounts: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 9.5h19" />
      <path className="i-number" d="M6.5 15h4" />
    </>
  ),
  trash: <path d="M4 7h16M9.5 7V4h5v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  phone: (
    <>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M11 18.5h2" />
    </>
  ),
  reports: (
    <>
      <path d="M4 20h16" />
      <path className="i-bar" d="M7 16v-5" />
      <path className="i-bar i-second" d="M12 16V5" />
      <path className="i-bar i-third" d="M17 16V9" />
    </>
  ),
  filter: <path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" />,
  // The funnel with a plus: the budget's views menu, which makes views as well as choosing them.
  'filter-plus': <path d="M12.5 5H3l6 7.5V19l4-1.5v-5l2-2.5M18.5 3v7M15 6.5h7" />,
  // A lightning bolt: Quick Budget's fills, in the toolbar beside Filter.
  bolt: <path d="M13.5 2.5L4.5 13.5h6.5l-1 8 9-11h-6.5z" />,
  // A sigma: what a figure is the sum of (Available to Budget's math).
  sum: <path d="M17.5 5H6.5l6 7-6 7h11" />,
  // An i in a circle: more about the figure beside it (what Available to Budget is made of).
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.75v.01" />
    </>
  ),
  // The same i on a filled circle: a transaction for review (accounts/ReviewMark.tsx), as new YNAB marks one.
  'info-fill': (
    <>
      <circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none" />
      <path d="M12 11v5.5M12 7.75v.01" stroke="var(--d-card)" strokeWidth="2.25" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path className="i-page" d="M3 10h18" />
      <path className="i-rings" d="M8 3v4M16 3v4" />
    </>
  ),
  // An eye, and the same eye struck through: the figures' show and hide (Titlebar's amounts button).
  eye: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      <path d="M4 4l16 16" />
    </>
  ),
  // A sun and a crescent moon: the look the title bar's appearance button turns to.
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  note: <path d="M5 3h10l4 4v14H5zM14.5 3v4.5H19M8.5 12h7M8.5 16h5" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 018 0V11" />
    </>
  ),
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.8 2.8L16 9.5" />
    </>
  ),
  sync: <path d="M19.5 10A7.8 7.8 0 005.6 7.2L4 9M4 4.5V9h4.5M4.5 14a7.8 7.8 0 0013.9 2.8L20 15M20 19.5V15h-4.5" />,
  // A schedule's: a page with a solid band across its top (the register's Scheduled Transactions heading), and two
  // arrows chasing each other round a loop (a schedule that repeats), as YNAB marks its scheduled rows.
  'calendar-band': (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M3.5 7.5a2.5 2.5 0 012.5-2.5h12a2.5 2.5 0 012.5 2.5V10h-17z" fill="currentColor" />
      <path d="M8 3v4M16 3v4" />
    </>
  ),
  repeat: <path d="M4 12V10a3 3 0 013-3h13M17 4l3 3-3 3M20 12v2a3 3 0 01-3 3H4M7 20l-3-3 3-3" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  // An arrow turning back, and its mirror: Undo and Redo.
  undo: <path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11" />,
  redo: <path d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13" />,
  // A clock turning back: the change history.
  history: <path d="M4.5 12a7.5 7.5 0 102.2-5.3L4.5 9M4.5 4.5V9H9M12 8v4.5l3 2" />,
  // Two arrows passing: money moved from one category to another (Recent Moves).
  swap: <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />,
  // A minus in a ring: money taken away (Recent Moves).
  'minus-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </>
  ),
  'plus-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  // A panel with its left column: the sidebar's show and hide, as macOS apps draw it.
  sidebar: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
    </>
  ),
  // The same panel with its right column: the budget's inspector's show and hide.
  inspector: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15 4v16" />
    </>
  ),
  // A flag as the phone draws it (ui/kit/icon.tsx): a pennant notched at its tail, filled for a flag that is set, and
  // its outline for a row with none, so the Flag column reads at a glance as YNAB's does.
  flag: <path d="M3.5 6h17l-3.75 6 3.75 6h-17z" fill="currentColor" />,
  'flag-outline': <path d="M3.5 6h17l-3.75 6 3.75 6h-17z" />,
  split: <path d="M12 21v-8M12 13L5.5 6.5M12 13l6.5-6.5M5 11V6h5M19 11V6h-5" />,
  bars: <path d="M4 6h10M4 12h16M4 18h7" />,
  // The rows' switch, three shapes that differ in kind, not just spacing (legible at 12px): tracks part-filled
  // (progress bars), two outlined cells (roomy rows), four thin lines (compact).
  rows: (
    <>
      <rect x="3" y="5" width="18" height="6" rx="1.5" />
      <rect x="3" y="13" width="18" height="6" rx="1.5" />
    </>
  ),
  'bars-on': (
    <>
      <rect x="3" y="5" width="18" height="6" rx="3" />
      <rect x="3" y="13" width="18" height="6" rx="3" />
      <rect x="3" y="5" width="12" height="6" rx="3" fill="currentColor" />
      <rect x="3" y="13" width="7" height="6" rx="3" fill="currentColor" />
    </>
  ),
  compact: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  edit: <path d="M14.5 5.5l4 4M4 20l1-5L15.8 4.2a1.4 1.4 0 012 0l2 2a1.4 1.4 0 010 2L9 19z" />,
  // A field that works out sums: a calculator's case, its display and its keys.
  calculator: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M8.5 7h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" />
    </>
  ),
  // Overspending owed on a credit card, beside its yellow: a card with its stripe.
  card: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  // A target: rings and a centre dot, beside the inspector's target headings.
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </>
  ),
  // A question mark in a ring: the title bar's Help menu.
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.4 9.4a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 1.9M12 16.8h.01" />
    </>
  ),
  // Overspent with cash, beside its red: a ring with "!", so the two read apart without their colours.
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5h.01" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof GLYPHS;

export function Icon({
  name,
  size = 14,
  style,
  className,
}: {
  name: IconName;
  size?: number;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `k-icon ${className}` : 'k-icon'}
      style={style}
    >
      {GLYPHS[name]}
    </svg>
  );
}
