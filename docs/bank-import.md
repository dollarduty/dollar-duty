# Bank import: decision note (2026-11-27)

**Decision: SimpleFIN Bridge, called straight from the browser, feeding the existing Import Transactions path.**

## What we need

Dollar Duty has no server that holds budgets, and it must stay a well-behaved second YNAB device: a pull may only
add transactions the way YNAB 4 desktop's file import adds them (unapproved, matched, deduplicated by YNABID). So a
bank feed has to (1) work from the browser with no Dollar Duty server holding bank credentials, (2) cost us nothing
per user, and (3) hand us plain transactions we can turn into the rows `{ import }` already writes.

## Options

| | Browser-only | Who pays | Coverage | Fit |
|---|---|---|---|---|
| **SimpleFIN Bridge** | Yes. Claim and `/accounts` send CORS headers for any origin (checked 2026-11-27: `OPTIONS /accounts` allows `authorization`; the claim `POST` answers with `Access-Control-Allow-Origin`). | The user, directly (about $15 a year to SimpleFIN, as of 2025). Nothing for us. | US and Canada only. | User-owned access URL; read-only; one request returns every account. |
| Plaid | No: needs a server holding a secret and per-item access tokens. | Us, per connected account per month. | Wide (US, CA, UK, EU). | Would make Dollar Duty a custodian of bank tokens. |
| GoCardless Bank Account Data (Nordigen) | No: secret key, server-side token exchange. New sign-ups were closed in 2025. | Free tier, then us. | EU/UK. | Same custody problem; closed to new apps. |
| Teller / MX / Finicity / Akoya | No: server with certificates or secrets. | Us. | US. | Same custody problem, contracts. |
| Self-hosted bridges (actual-server style) | Needs the user to run a server. | The user, in effort. | Depends. | Out of reach for most users. |
| Files only (today) | Yes. | Nobody. | Any bank with QIF/OFX/CSV. | Already built; manual. |

SimpleFIN is the only option that keeps "no server, nothing custodied by us" true. Its limits are acceptable for an MVP:
US/Canada only, about 24 requests a day, a 90-day window per request, no pending transactions unless asked.

## How it is built

- **Token stays on this device.** The setup token is claimed once (`POST` to the decoded claim URL) and the access URL
  it returns is kept in this browser's localStorage (`dd.bankImport`), shared by the phone and desktop views of the
  same browser. It is never written to the budget, to Dropbox, or into a URL: requests go to the access URL with its
  credentials stripped and sent as an `Authorization: Basic` header.
- **Links are per device and per budget.** Each Dollar Duty account links to at most one bank account and each bank
  account to at most one Dollar Duty account (`src/engine/bank/bank-import.ts`, `linkAccount`).
- **Nothing new writes entities.** A pull turns each linked bank account into a `FileAccount` (kind `ofx`, dates read
  as UTC days from `posted`, the bank's id as FITID `SimpleFIN:<id>`), and opens the same Import Transactions dialog
  (desktop) or sheet (phone) a file opens. The user sees the preview and presses Import; `{ import }` writes the rows
  as desktop does: unapproved, cleared, matched with hand-entered transactions, YNABID `YNAB:<amount>:<date>:<n>`.
- **Dedupe across pulls.** Plans from a bank set `fromBank`. Then `planImport` first leaves out a row whose FITID a live
  transaction of the account already has; on a YNABID clash with a different SimpleFIN transaction (a second
  same-amount, same-day charge seen on a later pull) the new row takes the next free `<n>` instead of being dropped.
  YNABIDs keep desktop's format, so a later OFX import in YNAB 4 desktop of the same days is deduplicated too.
- **Window.** First pull: the last 30 days. Later pulls: from 7 days before the last pull, at
  most 90 days back. Pending transactions are not asked for; they come once they post.
- **Before the account's start** is off by default for bank pulls, so linking an account opened today does not rewrite
  its starting balance; the preview offers the checkbox.

## Known limits (MVP)

- A transaction deleted after it was imported comes back if a later pull's window still covers it (YNAB 4's file
  import does the same). Undo of an import must stay able to re-import, so tombstones are not treated as "already".
- A bank account in another currency than the budget is refused with a message, not converted.
- No background or scheduled pulls: the user presses Import from Bank.
- SimpleFIN's `errlist` / `errors` messages are shown as text; a 403 on claim warns that the token may be compromised.

## Checked against SimpleFIN's own server (2026-11-27)

SimpleFIN's public developer demo (`demo:demo` at `beta-bridge.simplefin.org/simplefin`) was pulled through
`fetchAccounts` and imported twice into two accounts. All 58 transactions of each landed, each account's total equal to
the bank's to the cent, and the second pull brought in none (all 58 "already"). Its accounts reuse one another's
transaction ids, which SimpleFIN allows, and dedupe is per account, so nothing was lost. The same request from the
app's own origin in a browser was answered (CORS). The response is kept as `test/fixtures/simplefin/demo-accounts.json`
(`test/budget/bank-import-simplefin-demo.test.ts`). Not yet tried: claiming a real setup token, and a real bank's data.
