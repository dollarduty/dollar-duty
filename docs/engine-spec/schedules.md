# Schedules

A schedule holds its next date and a frequency. Dates are `yyyy-mm-dd` calendar days, with no time zone.

## Frequencies

Names as stored, in this order, with the words shown: `Once` Once, `Daily` Daily, `Weekly` Weekly, `EveryOtherWeek` Every other week,
`TwiceAMonth` Twice a month, `Every4Weeks` Every 4 weeks, `Monthly` Monthly, `EveryOtherMonth` Every other month, `Every3Months`
Every 3 months, `Every4Months` Every 4 months, `TwiceAYear` Twice a year, `Yearly` Yearly, `EveryOtherYear` Every other year.

## The next date, and the one before

- Once: the same date, both ways.
- Those counted in days or weeks move by that many days (1, 7, 14, 28).
- Those counted in months (1, 2, 3, 4, 6) keep the day of the month, or take the month's last day when it has no such day. Each date is
  worked out from the one before it, so 31 January, 28 February, 28 March: a day once lost does not come back.
- Those counted in years (1, 2) keep month and day; 29 February becomes 1 March in a year without one.
- Twice a month has a **start day**. The first date of a month is the start day. The second is 15 days later, or the month's last
  day when that would fall in the next month.
  - After a date on the start day comes the second date of that month. After any other date comes the start day of the next month.
  - Before a date on the start day comes the second date of the month before, except that before a January date it is always
    31 December. Before any other date comes the start day of the same month.

## Start day

- For a date and frequency newly chosen: 0 unless twice a month; then the day of the month if that is 15 or less, else that day less 15.
- For a stored schedule not twice a month: the stored number, or 0 when it isn't one.
- For a stored twice-a-month schedule the stored start day is kept only when it fits the date; otherwise it is worked out as for a new one.
  It fits when: the day is 15 or less and equals it; or the day is over 15 and is 15 more than it; or the date is 28 or 29 February
  and it is 13 or more. Missing or 0 never fits.

A stored schedule can't be read (null) when its frequency is not one of the names above or its date is not text of the form `yyyy-mm-dd`.

## Counting

How many times a schedule falls between two dates, both included:

- Once: 1 if its date is in the range, else 0.
- None when its date is after the end of the range.
- Otherwise the range is counted in full, dates before the schedule's own included. When its date is after the start of the range, the
  first date counted is found by stepping back from it, one occurrence at a time, to the first at or before the start; if that isn't
  the start itself, one step forward from there. When its date is before the start, by stepping forward to the first at or after it.
  From the first date, count forward one occurrence at a time. (Stepping back and forward can give other days at month ends.)

## Due and upcoming

- Due on a day: every date from the schedule's own up to and including that day, oldest first, and the first date after them. A
  schedule that happens once has no next date once it is due; when not yet due, its date is unchanged.
- Upcoming: its own date and those after it, as many as asked for (never fewer than its own); a schedule that happens once has just one.

## Ids

The transaction entered for a date has the id `<schedule id>_<date>_<n>`, `n` counting up from 0 to the first id not taken.
