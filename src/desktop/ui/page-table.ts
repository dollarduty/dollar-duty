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
    background: 'var(--d-band)',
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
  '& tr:hover td': { backgroundColor: 'var(--d-row-hover)' },
  '& tr.selected td': { backgroundColor: 'var(--d-selected)' },
  '& tr.line td': { color: 'var(--d-text-2)' },
});
