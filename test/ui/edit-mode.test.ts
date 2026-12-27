// @vitest-environment happy-dom
// The Edit button on the Budget tab opens the Edit Categories sheet: what its list lets a person rename, delete and reorder.
import { act } from '../support/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../support/dom';
import { category, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';

const data = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  },
});

let open: ReturnType<typeof mountPlan>[] = [];
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  data.clear();
  clearPhone();
  vi.useRealTimers();
});

function mount() {
  const plan = mountPlan({
    categories: [
      category('A1', 'Bills', 'Rent'),
      category('A2', 'Bills', 'Phone'),
      category('B1', 'Fun', 'Movies'),
      category('D1', 'Pre-YNAB Debt', 'Card'),
    ],
    months: [monthOf('2026-10', { A1: [0, 0, 0], A2: [0, 0, 0], B1: [0, 0, 0], D1: [0, 0, 0] })],
  });
  open.push(plan);
  const q = <T extends Element = HTMLElement>(sel: string) => plan.root.querySelector<T>(sel);
  const press = async (el: Element | null) => {
    await act(() => (el as HTMLElement).click());
  };
  const edit = () => press(plan.root.querySelector('.appbar-leading [aria-label="Edit"]'));
  return {
    plan,
    q,
    press,
    edit,
    all: <T extends Element = HTMLElement>(sel: string) => [...plan.root.querySelectorAll<T>(sel)],
  };
}

const names = (all: ReturnType<typeof mount>['all']) =>
  all('.el-group').map(
    (g) =>
      [
        g.querySelector<HTMLInputElement>('.el-head .el-name')?.value ??
          g.querySelector('.el-head .el-name')?.textContent,
        [...g.querySelectorAll<HTMLInputElement>('.el-row .el-name')].map((n) => n.value ?? n.textContent),
      ] as const,
  );

describe('Edit button', () => {
  it('opens the Edit Categories sheet and leaves the budget as it was', async () => {
    const { q, edit } = mount();
    expect(q('.edit-list')).toBeNull();
    await edit();
    expect(q('ios-sheet[label="Edit Categories"] .edit-list')).not.toBeNull();
    // The month, the bar and the "+ Transaction" button stay where they were: nothing is edited in place any more.
    expect(q('.budget-pager')).not.toBeNull();
    expect(q('.add-fab')).not.toBeNull();
    expect(q('.edit-title')).toBeNull();
  });

  it('is the only way in: the “…” menu no longer has an Edit Categories entry', async () => {
    const { plan, press } = mount();
    await press(plan.root.querySelector('.appbar-actions button[aria-haspopup]'));
    expect(document.body.textContent).toContain('Recent Moves');
    expect(document.body.textContent).not.toContain('Edit Categories');
  });

  it('has a Done button in the bar, and a pencil on each row for its details', async () => {
    const { q, all, edit, press } = mount();
    await edit();
    expect(q('ios-nav-stack > button[slot="trailing"]')?.getAttribute('aria-label')).toBe('Done');
    expect(all('.el-info')).toHaveLength(7);
    await press(q('[aria-label="Details for Phone"]'));
    expect(q('ios-page[heading="Phone"]')).not.toBeNull();
    expect(q('ios-page[heading="Phone"]')?.textContent).toContain('Hide Category');
  });

  it('adds a category to a master category from its details', async () => {
    const { q, edit, press } = mount();
    await edit();
    await press(q('[aria-label="Details for Bills"]'));
    await press(
      [...document.querySelectorAll('ios-page[heading="Bills"] button')].find(
        (b) => b.textContent?.trim() === 'Add Category',
      ) ?? null,
    );
    expect(q('ios-page[heading="New Category"]')).not.toBeNull();
  });

  it('lists the master categories and their categories, each with a handle, and a minus except in Pre-YNAB Debt', async () => {
    const { all, edit } = mount();
    await edit();
    expect(names(all)).toEqual([
      ['Bills', ['Rent', 'Phone']],
      ['Fun', ['Movies']],
      ['Pre-YNAB Debt', ['Card']],
    ]);
    expect(all('.el-handle')).toHaveLength(7);
    expect(all('.el-minus')).toHaveLength(5);
    // Pre-YNAB Debt and its categories are named for the accounts: text, not fields.
    expect(all('.el-name.fixed').map((n) => n.textContent)).toEqual(['Pre-YNAB Debt', 'Card']);
  });
});

describe('renaming in place', () => {
  const rename = async (
    m: ReturnType<typeof mount>,
    from: string,
    to: string,
    leave: 'blur' | 'Enter' | 'Escape' = 'blur',
  ) => {
    const input = m.all<HTMLInputElement>('.el-name').find((n) => n.value === from)!;
    await act(() => input.focus());
    await act(() => {
      input.value = to;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    if (leave === 'blur') await act(() => input.blur());
    else await act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: leave, bubbles: true })));
  };

  it('renames a category when its field is left', async () => {
    const m = mount();
    await m.edit();
    await rename(m, 'Rent', ' Mortgage ');
    expect(m.plan.changes).toEqual([{ editCategory: 'A1', set: { name: 'Mortgage' } }]);
  });

  it('renames a master category the same way', async () => {
    const m = mount();
    await m.edit();
    await rename(m, 'Fun', 'Wants');
    expect(m.plan.changes).toEqual([{ editGroup: 'M-Fun', set: { name: 'Wants' } }]);
  });

  it('Return finishes the rename, and Escape abandons it', async () => {
    const m = mount();
    await m.edit();
    await rename(m, 'Phone', 'Mobile', 'Enter');
    expect(m.plan.changes).toEqual([{ editCategory: 'A2', set: { name: 'Mobile' } }]);
    await rename(m, 'Movies', 'Cinema', 'Escape');
    expect(m.plan.changes).toHaveLength(1);
  });

  it('records nothing for a name that is empty, unchanged, or one desktop would not take, and says why', async () => {
    const m = mount();
    await m.edit();
    await rename(m, 'Rent', '   ');
    await rename(m, 'Rent', 'Rent');
    await rename(m, 'Rent', 'Home: rent');
    expect(m.plan.changes).toEqual([]);
    const input = m.all<HTMLInputElement>('.el-name').find((n) => n.value === 'Phone')!;
    await act(() => input.focus());
    await act(() => {
      input.value = 'A:B';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(m.q('.el-problem')?.textContent).toContain('“:”');
  });
});

describe('deleting', () => {
  // The confirmation is drawn on the page itself, not inside the list.
  const sheetButton = (_m: ReturnType<typeof mount>, label: string) =>
    [...document.querySelectorAll('.ios-action-sheet button')].find((b) => b.textContent === label) ?? null;
  const title = () => document.querySelector('.ios-action-title')?.textContent;

  it('asks first, and deletes a category only when confirmed', async () => {
    const m = mount();
    await m.edit();
    await m.press(m.q('[aria-label="Delete Phone"]'));
    expect(title()).toContain('Permanently delete “Phone”');
    await m.press(sheetButton(m, 'Cancel'));
    expect(m.plan.changes).toEqual([]);
    await m.press(m.q('[aria-label="Delete Phone"]'));
    await m.press(sheetButton(m, 'Delete Category'));
    expect(m.plan.changes).toEqual([{ deleteCategory: 'A2' }]);
  });

  it('deletes a master category with its categories, after the same question', async () => {
    const m = mount();
    await m.edit();
    await m.press(m.q('[aria-label="Delete Fun"]'));
    expect(title()).toContain('and all of its categories');
    await m.press(sheetButton(m, 'Delete Group'));
    expect(m.plan.changes).toEqual([{ deleteGroup: 'M-Fun' }]);
  });
});

describe('hiding instead of deleting', () => {
  const sheetButton = (label: string) =>
    [...document.querySelectorAll('.ios-action-sheet button')].find((b) => b.textContent === label) ?? null;

  it('is offered for a category and for a group, and deletes nothing', async () => {
    const m = mount();
    await m.edit();
    await m.press(m.q('[aria-label="Delete Phone"]'));
    expect(document.querySelector('.ios-action-title')?.textContent).toContain('Hide it instead');
    await m.press(sheetButton('Hide Category'));
    await m.press(m.q('[aria-label="Delete Fun"]'));
    await m.press(sheetButton('Hide Group'));
    expect(m.plan.changes).toEqual([
      { editCategory: 'A2', set: { hidden: true } },
      { editGroup: 'M-Fun', set: { hidden: true } },
    ]);
  });

  it('needs no explaining on a category’s or a group’s own page', async () => {
    const m = mount();
    await m.edit();
    for (const name of ['Phone', 'Fun']) {
      await m.press(m.q(`[aria-label="Details for ${name}"]`));
      expect(m.q(`ios-page[heading="${name}"] .ios-section-footer`)).toBeNull();
    }
  });
});

describe('the “…” menu', () => {
  it('keeps to the view, undoing, budgets and settings', async () => {
    const m = mount();
    await m.press(m.q('.appbar-actions button[aria-haspopup]'));
    const labels = [...document.querySelectorAll('.bar-menu-text')].map((t) => t.firstChild?.textContent);
    expect(labels).toEqual([
      'Collapse All',
      expect.stringMatching(/^(Show|Hide) Progress Bars$/),
      'Undo',
      'Recent Moves',
      'Open Budgets',
      'Hide Amounts',
      'Settings',
    ]);
  });
});

describe('reordering without a drag', () => {
  const key = async (el: Element | null, k: string) => {
    await act(
      () =>
        void (el as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
        ),
    );
  };

  it('moves a category a place with the arrow keys on its handle, within its master category', async () => {
    const m = mount();
    await m.edit();
    await key(m.q('[aria-label="Reorder Phone"]'), 'ArrowUp');
    expect(m.plan.changes).toEqual([{ moveCategory: 'A2', masterId: 'M-Bills', before: 'A1' }]);
    // Already first or last: nothing to record.
    await key(m.q('[aria-label="Reorder Rent"]'), 'ArrowUp');
    await key(m.q('[aria-label="Reorder Phone"]'), 'ArrowDown');
    expect(m.plan.changes).toHaveLength(1);
  });

  it('moves a master category a place the same way', async () => {
    const m = mount();
    await m.edit();
    await key(m.q('[aria-label="Reorder Fun"]'), 'ArrowUp');
    expect(m.plan.changes).toEqual([{ moveGroup: 'M-Fun', before: 'M-Bills' }]);
  });
});
