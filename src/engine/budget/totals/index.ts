// What a budget's figures add up to: a group's or the picked categories' month, a card's month, a register's balances. Every
// view shows these, so a total is worked out once. Reading only.
// The way in: the rest of the app imports this file, never the ones beside it (test/architecture.test.ts).
export { addUp } from './add-up';
export { cardMonth, shortToPayOff } from './card-month';
export { cellOf, groupTotals, overspentTotal, pickedTotals, upcomingTotal } from './month-totals';
export { registerBalances } from './register-balances';
