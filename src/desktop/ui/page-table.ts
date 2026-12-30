import { css } from '@emotion/css';

/** A page's table: the register's, and the payees', schedules' and reports' alike. */
export const table = css({
  width: '100%',
  borderCollapse: 'collapse',
  tableLayout: 'fixed',
  '& th': {
    position: 'sticky',
    top: 0,
    zIndex: 1,
    textAlign: 'left',
    padding: '0 10px',
    height: 34,
    fontWeight: 'var(--fw-medium)',
    fontSize: 'var(--fs-caption)',
    letterSpacing: 'var(--ls-caps)',
    textTransform: 'uppercase',
    color: 'var(--d-text-2)',
    // White as the tools over it, so a line marks where the headings end. Forced colours drop shadows: a border there.
    background: 'var(--d-card)',
    boxShadow: 'inset 0 -1px 0 var(--d-line)',
    '@media (forced-colors: active)': { borderBottom: '1px solid var(--d-line)' },
  },
  '& td': {
    padding: '0 10px',
    height: 38,
    fontSize: 'var(--fs-body)',
    fontWeight: 'var(--fw-medium)',
    borderBottom: `1px solid var(--d-line)`,
    color: 'var(--d-text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  '& td.edit': { padding: 0 },
  // The cell the arrow keys are on, as Actual rings its focused cell.
  '& td[data-field]:focus-visible': { outline: 0, boxShadow: `inset 0 0 0 1px var(--d-focus)` },
  '& .num': { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  '& .none': { color: 'var(--d-muted)', fontStyle: 'italic' },
  '& .split': { color: 'var(--d-muted)', fontStyle: 'italic' },
  // The row under the pointer is lit as the budget's is (budget.css): in at once, fading out. A selection is at once.
  '& :where(tbody) td': { transition: 'background-color var(--d-dur-quick) var(--d-ease-out)' },
  '& :where(tbody) tr:hover td': { backgroundColor: 'var(--d-row-hover)', transitionDuration: '0s' },
  '& tr.selected td': { backgroundColor: 'var(--d-selected)', transitionDuration: '0s' },
  '& tr.line td': { color: 'var(--d-text-2)' },
});
