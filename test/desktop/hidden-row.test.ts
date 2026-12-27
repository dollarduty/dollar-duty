// The View options menu (⋯ over the names) is gone. Its one choice with no other home, "Show hidden categories", is
// now the Hidden Categories row's arrow; a search lists the hidden categories it finds whatever the arrow says; Expand
// all never opens the row; Compact, the menu's other orphan, is the third button of the rows' switch.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hiddenArrow, hiddenListedOpen, rowOpenAfterFoldAll } from '../../src/desktop/model/hidden-row';

const ROOT = new URL('../..', import.meta.url).pathname;
const _source = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8');

describe('the Hidden Categories row', () => {
  it('its arrow opens and shuts it', () => {
    expect(hiddenArrow(false, false)).toEqual({ rowOpen: true });
    expect(hiddenArrow(true, false)).toEqual({ rowOpen: false });
  });
  it('⌥-clicked, it folds every group as any arrow does: shut when open, Expand all when shut', () => {
    expect(hiddenArrow(true, true)).toEqual({ foldAll: true });
    expect(hiddenArrow(false, true)).toEqual({ foldAll: false });
  });
  it('Expand all leaves it shut; Collapse all shuts it', () => {
    expect(rowOpenAfterFoldAll(false, false)).toBe(false);
    expect(rowOpenAfterFoldAll(true, false)).toBe(true);
    expect(rowOpenAfterFoldAll(true, true)).toBe(false);
  });
  it('a search lists the hidden categories it finds, even with the row shut', () => {
    expect(hiddenListedOpen(false, '')).toBe(false);
    expect(hiddenListedOpen(false, '  ')).toBe(false);
    expect(hiddenListedOpen(false, 'xmas')).toBe(true);
    expect(hiddenListedOpen(true, '')).toBe(true);
  });
});

