# What a golden case judges

Every kind of write Dollar Duty makes, in both directions: desktop's own code making the change (`actions` in `case.json`,
judged by desktop's numbers) and Dollar Duty making it (the `phoneWrites` sync direction, judged by desktop importing the
diff to the same state). The cases themselves are in this folder; how they were made is in `README.md`.

`missing — why` is a gap, not a pass. `knownBad` is a case the replay expects to keep failing: a bug found, not a test
switched off.

## Transactions

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Add an outflow | `desktop-register` | `two-sync` |
| Add an inflow | `desktop-register` | `sync-register` |
| Add uncategorized | `desktop-register` | `two-sync` |
| Add with odd paise | `desktop-register`, `example-01`… | `two-sync`, `sync-register`, `sync-splits` |
| Add dated in a future month | `desktop-register` | `two-sync` |
| Edit amount | `desktop-register` | `two-sync`, `sync-register` |
| Edit category | `desktop-register` | `two-sync` |
| Edit date, payee, memo or cleared | `desktop-register` | `sync-register` |
| Delete | `desktop-register` | `two-sync` |

## Splits

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Add, lines mixing spending, income and no category | `desktop-register` | `sync-splits` |
| Edit one line | `desktop-register` | `sync-splits` |
| Delete a line | `desktop-register` | `sync-splits` |
| Lines that sum to zero | `desktop-register` | `sync-splits` |
| A new payee on a split | `desktop-register` | `sync-split-new-payee` |
| A split whose payee already exists | `desktop-register` | `sync-split-existing-payee` |
| A transfer line inside a split, added | `desktop-split-transfer` | `sync-split-transfer` |
| A transfer line moved to another account, its amount and memo changed | `desktop-split-transfer` | `sync-split-transfer` |
| A transfer line made a category line again; a category line made a transfer | `desktop-split-transfer` | `sync-split-transfer` |
| A split with a transfer line deleted (its other side goes) | `desktop-split-transfer` | `sync-split-transfer` |
| A transfer line to an off-budget account, with and without a category | `desktop-split-transfer` | `sync-split-transfer` |
| The split's date changed (its other sides follow) | missing — no oracle action edits a split's date | `sync-split-transfer` |
| The other side edited from its own register (date to the split, memo to the line) | missing — only probed with the oracle | `sync-split-transfer` |
| A scheduled split with a transfer line, entered now and entered when due | `desktop-split-transfer` | `sync-split-transfer` |
| Moving a split with a transfer line to another account | missing — refused in Dollar Duty (`split-on-desktop`) | missing — refused |

## Transfers

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| On-budget ↔ on-budget | `desktop-register` | `two-sync`, `sync-register` |
| On-budget ↔ off-budget | `desktop-register` | `sync-register` |
| On-budget ↔ off-budget, its category picked, changed or removed afterwards, from either side | missing — only Dollar Duty's write is judged | `sync-transfer-category` |
| Edit one side | `desktop-register` | `sync-register` |
| Delete | `desktop-register` | `sync-register` |
| Inside a split | same gap as above | impossible — see above |

## Schedules

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Create | `desktop-schedules` | `sync-schedules` |
| Edit | `desktop-schedules` | `sync-schedules` |
| Enter the next occurrence | `desktop-schedules` | `sync-schedules` |
| Skip this payment | `desktop-schedules` | `sync-schedules` |
| Delete | `desktop-schedules` | `sync-schedules` |
| Every due occurrence entered as desktop opens the budget | missing — that is desktop's open, not an edit its screens make; the phone's `enterDue` is judged by `sync-schedules`, and desktop imports its result | `sync-schedules` |

## Accounts

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Add each kind: Checking, Savings, Cash, CreditCard | `desktop-catalog` | `sync-accounts` |
| On and off budget | `desktop-catalog` | `sync-accounts` |
| Opening balance positive, negative and zero | `desktop-catalog` | `sync-accounts` |
| Close (hide) | `desktop-catalog` | `sync-accounts` |
| Rename | `desktop-catalog` | `sync-accounts` |
| Note | `desktop-catalog` | `sync-accounts` |
| Type and on/off budget of an existing account | `desktop-catalog` | `sync-accounts` |
| Move in the account list | missing — no oracle action for the account order | `sync-accounts` |
| Delete | missing — every fixture and oracle-made account has a starting-balance transaction, so desktop's Delete Account refuses it; the engine tests cover the refusal | missing — same |

## Budgeted amounts and overspending

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Change Budgeted in one category | `desktop-catalog` | `two-sync`, `sync-catalog` |
| Move money between categories | `desktop-catalog` (two Budgeted cells; desktop has no separate move) | `two-sync`, `sync-catalog` |
| Across a month boundary | `desktop-catalog` | `sync-catalog` |
| Into an overspent category | `desktop-catalog` | `sync-catalog` |
| Overspending carried into the next month | `two-fixture`, `desktop-catalog` | `sync-catalog` |
| Confined overspending | `desktop-catalog` | `sync-catalog` |
| Quick Budget | missing — no oracle action opens desktop's Quick Budget; its result is Budgeted cells, which `desktop-catalog` judges | `sync-catalog` |
| A month's note and a category's note | `desktop-catalog` | `sync-catalog` |

## Categories

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Add a category | `desktop-catalog` | `sync-catalog` |
| Add a group (master category) | missing — no oracle action creates one yet | `sync-catalog`, `sync-groups-no-room` (32, past where desktop renumbers) |
| Rename a category | `desktop-catalog` | `sync-catalog` |
| Rename a group | missing — same | `sync-catalog` |
| Hide a category | `desktop-catalog` | `sync-catalog` |
| Show a hidden category again | missing — `unhideCategory` needs a `HiddenSubCategoryDescriptor` the harness has not built | `sync-catalog` |
| Hide a group | missing — same as groups above | `sync-catalog` |
| Move a category under another master | `desktop-catalog` | `sync-catalog` |
| Move a group | missing | `sync-catalog` |
| Two categories with one name, under different masters | `desktop-catalog` | `sync-catalog` |
| Delete a category | missing — no oracle action | `sync-catalog` |
| Delete a group | missing | `sync-catalog` |

## Payees

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Rename | `desktop-catalog` | `sync-catalog` |
| Combine into another payee (rename to its name) | missing — the oracle's rename is the plain `Payee.name` setter; the combine is `PayeeManager.renamePayee`, not driven yet | `sync-catalog` |
| Hide or show in the list | `desktop-catalog` | `sync-catalog` |
| The category it fills in | `desktop-catalog` | `sync-catalog` |
| The memo and amount it fills in | `desktop-catalog` | missing — the app learns these from entered transactions (`updateAutoFillSettings`), not from a screen change; `two-sync` and `sync-register` exercise the learning |
| Add a rename rule | missing — no oracle action builds a `payeeStringCondition` | `sync-catalog` |
| Edit or remove a rename rule | missing | `sync-catalog` |
| Rename existing transactions | missing | `sync-catalog` |
| A new payee created by a transaction | `desktop-register` | `two-sync` |

## Reconciliation

| Kind | desktop → phone | phone → desktop |
|---|---|---|
| Reconcile to a statement | missing — desktop's Reconcile window drives its model; no oracle action yet | `sync-reconcile` |
| Adjust the balance | missing | `sync-reconcile` |
| A loan payment's interest and escrow, charged on the off-budget loan | missing | `sync-loan-charge` |
| Cleared / uncleared on a transaction | `desktop-register` | `sync-register` |

## Two devices, one budget

| Kind | Case |
|---|---|
| Both edit the same transaction offline | `conflict-edit-edit` |
| Phone deletes what desktop edited | `conflict-delete-edit` |
| Both create in the same month | `conflict-both-create` |
| Both change the same Budgeted cell | `conflict-budget` |
| Phone writes while desktop has a newer `.yfull` | `conflict-edit-edit`: its `before/` is desktop's save (a newer `Budget.yfull`) and the phone starts from it |

The expected result of every conflict is what desktop wrote after the merge, never what we think it should be.

## Not a budget change

| Kind | Why it has no case |
|---|---|
| Undo and redo | Not a new kind of write: each re-sends a change kind already covered above. The oracle's app rounds replay a change/undo/redo chain. |
| `budgetMetaData` and settings | Not a budget change; the oracle probes them and the settings tests judge them. |

## A bug found by these cases

`sync-split-new-payee` and `sync-split-existing-payee` found that when the phone entered a split, Dollar Duty wrote the
payee with `autoFillCategoryId: "Category/__Split__"`, new payee or not. Desktop never stores a split's category on a
payee (`Payee.as` keeps the one it had), so it cleared it and resolved a conflict on the payee. The numbers were the same,
which is why the bug survived the number judges; the sync state is where it showed. Fixed in `learnAutofill`
(`src/engine/budget/changes/fields.ts`): a split leaves the payee's category as it was. Both cases were re-made by desktop with
the fix, and desktop now takes the phone's payee with no conflict.
