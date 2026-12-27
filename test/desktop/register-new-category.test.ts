import { describe, expect, it } from 'vitest';
import { newCategoryFrom } from '../../src/desktop/model/new-group';

// As in YNAB 4: a category typed that the budget doesn't have opens Add New Category with "Group: Name" split.
const groups = [
  { id: 'debt', name: 'Pre-YNAB Debt', debt: true },
  { id: 'bills', name: 'Monthly Bills', debt: false },
  { id: 'fun', name: 'Fun', debt: false },
];

describe('add category from the register', () => {
  it('reads "Group: Name" when the group is one of the budget’s', () => {
    expect(newCategoryFrom('fun: Concerts', groups)).toEqual({ groupId: 'fun', name: 'Concerts' });
  });
  it('otherwise takes the whole text as the name, in the first group that takes categories', () => {
    expect(newCategoryFrom(' Gym ', groups)).toEqual({ groupId: 'bills', name: 'Gym' });
    expect(newCategoryFrom('Travel: Japan', groups)).toEqual({ groupId: 'bills', name: 'Travel: Japan' });
    expect(newCategoryFrom('Pre-YNAB Debt: Visa', groups)).toEqual({ groupId: 'bills', name: 'Pre-YNAB Debt: Visa' });
  });
});
