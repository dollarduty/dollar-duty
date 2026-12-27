// The Budget tab's own choices: what it keeps when it is put away and read back, and what a saved value that is not
// what the tab wrote turns into.
import { describe, expect, it } from 'vitest';
import { readTabChoices, TAB_CHOICES } from '../../src/ui/tabs/budget/tab-choices';

describe("the Budget tab's choices", () => {
  it('starts with the progress bars and amounts shown, the filter on all, and no group folded away', () => {
    expect(TAB_CHOICES.name).toBe('budget-tab');
    expect(TAB_CHOICES.defaults).toEqual({ bars: true, hideAmounts: false, filter: 'all', collapsed: [] });
  });
  it('reads folded groups that are not a list as none', () => {
    expect(readTabChoices({ ...TAB_CHOICES.defaults, collapsed: 'Bills' })).toEqual({
      ...TAB_CHOICES.defaults,
      collapsed: [],
    });
  });
  it('keeps a list of folded groups as it is', () => {
    expect(readTabChoices({ ...TAB_CHOICES.defaults, collapsed: ['Bills'] }).collapsed).toEqual(['Bills']);
  });
});
