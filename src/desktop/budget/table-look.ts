// The category table's boxes and figures, shared by its rows and by the placeholder drawn while a budget is read.
import type { CSSProperties } from 'react';
import { css } from '@emotion/css';

/** The figures a month has: Budgeted, Activity, Available. */
export const MONEY = 3;
/**
 * A category's name starts past its group's chevron and the checkboxes' column, at NAME_INDENT, level with its group's
 * name: 10px, the chevron's 20px column, then PICK_COLUMN.
 */
const NAME_INDENT = 52;
/** The checkboxes' column, a group's after its chevron and each category's under it (PickBox): the box and its gap. */
const PICK_COLUMN = 22;

/** A group's row head and its chevron's box; the placeholder shown while the budget is read (app/Reading.tsx) draws its rows with these too. */
export const groupHeadBox = css({
  paddingInline: `${NAME_INDENT - PICK_COLUMN - 20}px 10px`,
  lineHeight: '40px',
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
});
export const caretBox = css({
  all: 'unset',
  color: 'var(--d-text-2)',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 20,
  flexShrink: 0,
  boxSizing: 'content-box',
  height: 24,
  paddingInline: 2,
  marginInline: -2,
});

export const nameText = css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 });

/** A figure is never cut short, so a cell clips rather than adds "…" to it; figures read at the cell's end, so RTL lines them up. */
// A figure wider than its column is cut at the column's end and fades there (budget.css .money[data-cut], cut-figure.ts),
// so it ends on the same edge as every whole figure: the columns' width comes from the window, never from the figures
// (budget-grid figureWidth). Its full figure is its tooltip and what a screen reader hears.
export const cellText: CSSProperties = {
  padding: '0 5px',
  lineHeight: 'var(--dd-row)',
  textAlign: 'end',
  display: 'block',
  maxWidth: '100%',
  overflow: 'hidden',
  whiteSpace: 'nowrap',
};
export const groupCell: CSSProperties = { ...cellText, lineHeight: '40px' };
export const nameBox = css({
  paddingInline: `${NAME_INDENT}px 10px`,
  minHeight: 'var(--dd-row)',
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
  color: 'var(--d-text)',
});
/** A category's row starts its checkbox where the name would, the name after it. */
export const pickedBox = css({ paddingInlineStart: NAME_INDENT - PICK_COLUMN });
