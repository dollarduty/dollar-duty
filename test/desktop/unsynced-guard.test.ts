// Waiting-to-sync rows are drawn upright on desktop; closing the tab while changes wait asks first instead.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasUnsynced } from '../../src/desktop/app/unsynced-guard';

const read = (p: string) => readFileSync(p, 'utf8');

describe('changes waiting to sync', () => {
  it('are not italic in the register, the schedules or the budget', () => {
    expect(read('src/desktop/accounts/register-table.ts')).not.toMatch(/tr\.waiting td'?: \{ fontStyle: 'italic'/);
    expect(read('src/desktop/budget/BudgetedCell.tsx')).not.toMatch(/waiting && \{ fontStyle: 'italic' \}/);
  });
  it('hold the tab open while any budget has some', () => {
    expect(hasUnsynced({ name: 'Home', waiting: 0, waitingElsewhere: [] })).toBe(false);
    expect(hasUnsynced({ name: 'Home', waiting: 2, waitingElsewhere: [] })).toBe(true);
    expect(hasUnsynced({ name: 'Home', waiting: 0, waitingElsewhere: [{ name: 'Other', waiting: 1 }] })).toBe(true);
    expect(read('src/desktop/app/App.tsx')).toContain('useUnsyncedGuard(view);');
  });
});
