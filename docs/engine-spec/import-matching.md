# Matching imports

Which transaction already in the account an imported one is the same as. Money must never be counted twice, or matched to the wrong one, so these
are the rules YNAB 4 users know. Dates are `yyyy-mm-dd`; amounts are already rounded.

A **check number** counts only when it is numeric text (spaces around, a sign and decimals allowed); two agree when both count and are the same whole number (`007` and `7`).

## A match in the same account

A transaction can match when all of these hold:

- Same amount.
- At most 10 days apart, or at most 60 when their check numbers agree.
- Not already used for another row of this import, and not itself a matched pair.
- Not a split, and not the other side of a transfer line inside a split.
- It has no import id of its own (`hasImportId`), unless it was entered by hand, when that is ignored.
- It came from the right place: entered by hand; entered on a phone; or imported from a bank, with a bank id. One imported from a bank with neither id can match only when the file is OFX or QFX.

Of several:

1. If the row's check number counts, those with the same whole number, if any, are the only ones considered.
2. Otherwise only those nearest in date.
3. Of what is left, the one whose payee's name is nearest to the row's: the fewest letters added, removed or replaced to turn one into the other. Two letters swapped count as two. Upper and lower case differ. One with no payee is further than any with one.
4. Still equal: the last in the order given.

## The other side of a transfer

An imported transfer to another account may already have its other side there, imported from that bank. It can be that one when all of these hold: the opposite amount; days apart as above; imported (from a
bank or a phone), not entered by hand; not already used, not a matched pair, not a transfer, and with no transfer in its lines. Of several, the nearest in date; still equal, the first in the order given.
