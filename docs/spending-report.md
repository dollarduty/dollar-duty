# The Spending report's rules

What the figures on the Spending report must hold, on the desktop and the phone. The code is `src/engine/budget/reports/spending.ts`
(comparisons) over `src/engine/budget/reports/reports.ts` (what is counted). Cut down on 2026-12-23 from the redesign spec of
2026-11-30; the layout has changed since, so for the screens read the code.

## Always true

1. Every figure comes from one pass, `included()` in `reports.ts`. There is no second filter.
2. The rows listed, plus "N more", less Money back, add up to TOTAL, for every filter and at every level drilled into.
3. A row's transactions add up to the row. A split counts line by line.
4. A group is the sum of its categories.
5. Export writes the report as desktop has it. Figures that are ours (share, comparisons) are on screen only.
6. All of this holds on YNAB 4's rules and on new YNAB's.

Spending is shown as a positive figure. Money back has a "+" and its own section. Colour never carries a meaning alone.

## What is counted

| Case | YNAB 4's rules | New YNAB's rules |
|---|---|---|
| Transfer between budget accounts | Left out | Same |
| Transfer to a tracking account | Spending, with a note naming the account | Same |
| Income categories | Left out | Same |
| Starting balance | Counted, as desktop does | Left out |
| A card's payment category (Pre-YNAB Debt) | Counted | Left out |
| Hidden categories | One "Hidden Categories" row | Under the group each was hidden from |
| Uncategorized | A row of its own, ranked with the rest | Same |
| Refund, the row still spending | Netted in the row | Same |
| Row that is money back over the range | Under Money back, still netted in TOTAL | Same |

A payee is its name, as in desktop's Spending By Payee.

## Comparisons

- **Typical**: the median of the 6 full months before the range. Months before the budget's or the row's first are left out;
  with fewer than 3 left the row is "new". A median, so one big repair does not move it.
- **Yearly bills**: a row with nothing in 3 or more of those months. Its typical is its last 12 months over 12, never flagged.
- **Period before, year before**: sums of the matching months, so the rows' changes add up to TOTAL's. Typical is a median and
  budgeted is a plan: neither adds up, and neither has a "What moved it" list of payees.
- **Budgeted** counts every category in the group, spent in or not, as YNAB's Assigned does.
- **A month still going** is compared up to today's day of the month, on every side.
- **Flagged**: over by 25% of the base and 2% of TOTAL; against budgeted, 10% and 0.5%.
- **Unusual transaction**: 3 times the row's usual one, a fifth of the row, and well above what that payee was paid before.

The desktop shows spending and share only. The comparisons are on the phone.
