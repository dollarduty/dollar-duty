# Bank files

Reading a QIF, OFX/QFX or CSV file into accounts and transactions. Nothing here knows the budget. A date or amount that can't be
read for sure is refused rather than guessed.

- The kind goes by the file name's extension, in any case: `qif`; `ofx` and `qfx`; `csv`. Any other: none.
- Text is UTF-8, a byte order mark at the start dropped. An OFX file's header (in its first 2,048 bytes, lines `ENCODING:` and `CHARSET:`,
  any case) may say otherwise: with encoding USASCII and a charset, one naming 1252 is Windows-1252, one starting `ISO-` is that, any other
  is that with `iso-` before it. An encoding the platform doesn't know: UTF-8.
- Accounts without transactions are left out and counted. No accounts left is a problem, in these words: the format's own problem if it has
  one (below); else, if there were accounts, "There are no transactions in this file."; else "Nothing in this file could be read. It may
  be empty or damaged: download it from your bank again."

## Dates (QIF, CSV)

- A file's dates are day-month-year, month-day-year or year-month-day (offered in that order); nothing in the file says which. The orders
  possible are those in which every date of every account with transactions is a real day; each account gets the list. None:
  "The dates in this file are not in a format Dollar Duty knows." An OFX file's accounts have an empty list.
- The order to start with is the budget's own if possible, else the first possible, else the budget's own.
- `/`, `.`, `-` and `'` all separate the parts; spaces around parts, and a time after the date (space, one or two digits, colon, two digits,
  anything), are ignored. With separators there must be exactly three parts, each 1 to 4 digits.
- Without separators, digits only: six are two for each part; eight are four for the year and two for each other, in the order asked. Any other length: no date.
- A year of one or two digits is 19xx when over 70, else 20xx. Years 1000 to 3000. The day must exist in its month.

## Amounts

- A `-` before the first digit, or at the very end, makes it negative; brackets around all of it turn the sign round. Everything but digits, `.` and `,` is then ignored.
  No digits: not a number.
- The last `.` or `,` is the decimal point and earlier ones are thousands separators, except that all of them are thousands
  separators when there are two or more, all the same character; or when there is one, with exactly three digits after it and one to three,
  not starting with 0, before it, and the budget's currency has fewer than three decimal places. OFX writes no thousands separators: there the
  one separator is always the decimal point.
- Rounded to the decimal places asked for, a half away from zero.
- Files are read to 3 decimal places. An amount that isn't a number counts as 0 in QIF and CSV; in OFX it is a problem: "Could not read the
  amount <as written> in this file."

## QIF

Lines end with CR LF, CR or LF, and are trimmed. The first character says what a line is, the rest is its value (trimmed; empty text is null,
an empty payee is "").

- `!Type:` (any case) starts an account. Types, in any case, and the account type each gives: Bank "Bank", CC and CCard "Credit Card", Cash "Cash",
  Oth A "Other Assets", Oth L "Other Liabilities". Any other type: its lines are skipped until the next known type. A file with no `!Type:`
  line is a Bank one from its start.
- `!Account` starts a description of an account; its `N` line is the number (bankAccountId, as written) of the next account started. Its other lines are skipped.
  Any other `!` line only ends such a description.
- In an account: `D` date (as written), `T` amount, `N` check number, `P` payee, `M` memo, `L` category (skipped once the transaction has split lines). Split
  lines: `S` category, `E` memo, `$` amount; `$` ends the line. A line may begin with any of the three. `^` ends the transaction, which is dropped when it has no
  date. One with no `^` after it is dropped. Other letters are skipped.
- An account is kept when the next one starts or the file ends; one met before an unknown type is dropped with it.
- Problem when no account was found but an unknown type was: "This file only has investment records, such as share trades, which a YNAB4 budget can’t hold."

## OFX and QFX

A header, then `<OFX>` (any case) and tags, each with its text up to the next tag. Closing tags of values are optional, so SGML and XML files read
alike. Tag names in any case. Text is trimmed; entities (`&amp; &lt; &gt; &quot; &apos; &nbsp;`, decimal and hex numbers) are resolved, an unknown one left as it is,
a no-break space becoming a space; CDATA is plain text. No `<OFX>`: no accounts.

- Accounts are the statements `STMTRS`, `CCSTMTRS`, `INVSTMTRS`; one starts at its tag and ends at its closing tag, the next statement's start, or the end of the file. `BANKID` or
  `BROKERID` is its fid, `ACCTID` its bankAccountId, `ACCTTYPE` its accountType; inside a transaction these are skipped (they are the other party's).
- The first non-empty `FID` within the sign-on (`SIGNONMSGSRSV1` or `SIGNONMSGSRS`), if there is one, is every account's fid instead.
- Transactions are `STMTTRN`, ended by the closing tag, the next one, or the statement's end. `DTPOSTED` date, `TRNAMT` amount, `FITID` fitId, `NAME` or `PAYEE` payee, `MEMO` memo,
  `CHECKNUM` check number. `REFNUM` is the check number only when there is no `CHECKNUM` and the type (`TRNTYPE`) is CHECK or not given.
- The date is the first eight digits, YYYYMMDD, whatever follows; one that isn't a real day is no date. A transaction with no date is dropped.
- Trades in an investment statement are not transactions.

## CSV

- The first line names the columns, in any case and order: Date, Payee, Category, Memo, Outflow, Inflow, Amount, Check. Others are ignored. It must
  have Date, and Amount or Outflow or Inflow. Otherwise, or when no transaction is found, the problem is: "The first line of a CSV file must name its columns: Date, Payee, Category, Memo, Outflow and Inflow."
- The separator is a comma if the first line has one, else a semicolon if it has one, else a tab if it has one, else a comma. One within double quotes separates nothing. Quotes are dropped; values are trimmed.
- One transaction a line; blank lines, lines with no date and lines with no amount of any kind are skipped. The amount is Amount when there is such a column, else inflow less outflow.
- One account, with no id or type.

## What an account is called

`<type>: ********<last four characters of its number>`; only the half there is; "this file" when there is neither.
