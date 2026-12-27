# Quick Budget

Amounts offered for a category's budget in a month, and for all the empty ones at once. `spent` is positive when money went out.
Amounts are rounded to the currency's decimal places. A month or category with no figures counts as 0.

## Averages

- They look back from the present, not from the month being budgeted: the last month counted is last month, or this month when the
  month being budgeted is after this one. "The present" is the calendar month of today's date.
- The **history** within a limit is how far back the furthest month with any data lies, counted from there: with a limit of 12 and data
  only 5 and 2 months back, it is 5. No data within the limit: 0.
- The average over n months is what was spent in all of them, months without data too, divided by n. A half cent rounds up
  (towards positive), never "away from zero". Over 0 months it is 0. It is never negative zero.

## For one category, in this order

1. `budgeted-last-month`: what was budgeted the month before the one being budgeted.
2. `outflows-last-month`: what was spent in that month.
3. `average`: over the history within 3 months, only when that is 2 or more. It says how many months.
4. `average-year`: over the history within 12 months, only when that is 4 or more. It says how many months.
5. `scheduled`: what schedules will spend from it in the month.
6. `balance-to-zero`: what the budgeted amount would have to be for the month's balance to be 0.

## For a whole month

For each category given, in the order given; one whose amount would not change is left out.

- `zero`: 0 for every category that has an amount.
- Every other kind fills only categories with nothing budgeted, with the amount above (the averages over the history within their
  limit, however short), and leaves out amounts that round to 0.
