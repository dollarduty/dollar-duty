// The register's flag is a first-class column, as new YNAB's: its own heading, a 16px pennant on every row (the outline
// where none is set), and a menu with number keys. It was a 10px flag inside the select box's cell, hidden until hover.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT } from '../../src/desktop/accounts/columns';
import { registerColumns } from '../../src/desktop/accounts/SplitLines';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('the Flag column', () => {
  it('is a column of its own, counted by every full-width row', () => {
    expect(registerColumns(false, { ...DEFAULT, flag: false }) + 1).toBe(registerColumns(false, DEFAULT));
    for (const f of ['TransactionRow', 'ScheduledRows']) expect(read(`src/desktop/accounts/${f}.tsx`)).toMatch(/columns\.flag && \(\s*<td className="dd-flag-col">/);
    for (const f of ['NewTransaction', 'SplitLines']) expect(read(`src/desktop/accounts/${f}.tsx`)).toContain('{columns.flag && <td />}');
  });
  it('draws a 16px pennant on every row, its outline when none is set, never hidden', () => {
    const menu = read('src/desktop/accounts/FlagMenu.tsx');
    expect(menu).toContain(`name={color ? 'flag' : 'flag-outline'} size={16}`);
    expect(menu).not.toMatch(/opacity: color/);
    expect(menu).not.toMatch(/size=\{10\}/);
    expect(read('src/desktop/accounts/SelectionMenu.tsx')).not.toMatch(/name="flag" size=\{10\}/);
  });
  it('offers No flag and the six flags on the keys 0 to 6', () => {
    const menu = read('src/desktop/accounts/FlagMenu.tsx');
    expect(menu).toContain("text: 'No flag'");
    expect(menu).toContain("key: '0'");
    expect(menu).toContain('key: String(i + 1)');
  });
  it('drops the coloured edge on the row, which stood in for a flag too small to see', () => {
    expect(read('src/desktop/accounts/TransactionRow.tsx')).not.toContain('inset 3px 0 0');
    expect(read('src/desktop/accounts/ScheduledRows.tsx')).not.toContain('inset 3px 0 0');
  });
});
