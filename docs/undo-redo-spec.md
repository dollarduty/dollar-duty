# Undo, redo and Recent Moves

Decided 2026-10-17. Desktop YNAB 4 has only a one-level "undo delete" for transactions;
it has no edit undo, no redo and no log of budget moves. This is phone-only
behaviour, so it can never change what desktop shows. It only ever produces ordinary edits.

## Principles

1. **An undo or a redo is a new edit.** The sync core knows nothing about it. It is stamped and published like
   any other change, so desktop sees someone changing a value.
2. **Redo is the undo of an undo.** One code path; the only difference is which side (`before`/`after`) is written.
3. **Guard.** "Last write wins" is measured at sync time, not at the tap. An undo made offline is stamped
   *after* a desktop edit made later in real time, and would silently beat it. So every undo/redo expects the
   value it replaces (the other side of the act's fact). When the budget no longer holds that value at the moment the
   edit is applied, the edit is **skipped, not forced**, and reported as a conflict. The entry flips back and
   shows "Changed on desktop". If the budget already holds the value we were going to write, the edit is
   skipped silently (nothing to do). A normal edit (not an undo) is never guarded.
4. Delete is undone by **re-creating** the transaction (new id, transfer partner and all), never by clearing
   the tombstone. Known loss: a Reconciled transaction comes back
   as Cleared. Cleared balances are identical.
5. The waiting steps are applied in order, so an undo of a change not uploaded yet finds the budget exactly as
   that change left it. An undo or redo straight after the step it reverses, with no waiting step since touching
   the same things, cancels that step instead (a queued add, delete, amount or note is simply gone, payee and
   all) rather than being uploaded and reverted. (src/engine/budget/changes/log.ts, `toggle`.)

## Operations (what the history records)

Every act is a list of facts, each one field of one entity with its value `before` and `after`:

| change | facts | undo writes | guard |
|---|---|---|---|
| budgeted amount, or moving money (1..n categories) | `budgeted` per month+category | `before` | current `= after`; all categories of the gesture succeed or none |
| note | `note`, month or category-month | `before` | current `= after` |
| transaction edit | one fact per changed field: date, amount, memo, flag, cleared, category, payee | the changed fields `= before` | each field `= after` (payee compared by name) |
| add | `tx`: none before, the transaction after | waiting: cancel it. Sent: delete it | fields still as added |
| delete | `tx`: the transaction before, none after | waiting: cancel it. Else re-create | none (nothing to overwrite) |

Moving money is relative as made: the move itself (not its undo or redo) adds `after − before` to each
category, whatever the cell holds when the step is written, so a move made offline lands on top of what desktop
budgeted meanwhile instead of putting back the totals the phone saw. Its undo and redo keep the guard above.
Setting a budgeted amount stays absolute: the amount typed is the amount written. Tests:
`test/budget/offline-moves.test.ts`. Known residual: the move is no longer idempotent on the screen, so if iOS
kills the page between saving the synced budget (IndexedDB) and settling the log (localStorage), the move shows
twice until the next sync settles it. The upload itself is unaffected (the flight decides that).

Entry state: `undone`, `pending` (a waiting undo or redo step) and `blocked` (a toggle was refused).
History is kept on the phone, newest first, at most **50** entries, plus any older act a waiting step still
needs. The toast offers Undo for the change just made; Recent Moves and the history list let any entry be
toggled, and the guard is what makes that safe out of order.

## Tests (test/budget/history.test.ts)

Changes are recorded the way the screens make them (`record`) and the waiting steps applied with `apply` on a replica (the state after importing desktop's latest, which is what the phone
applies onto). Desktop edits are `replica.write` with values the phone never uses (7000+), so any overwrite is
visible.

* Apply, undo, redo for every kind; and undo-all returns the budget to its starting state (property, fast-check).
* Desktop edits a guarded field between the change and the undo or redo: its value survives, a conflict is
  reported, and the history entry flips back to blocked (property).
* Same, when the original change was never uploaded (the steps apply in order).
* An undo straight after its change cancels it; one after later changes to the same value does not.
* What the screens show is what the upload writes (property).
* Delete of a transfer and re-create restores both sides, with desktop's `_T_0` id.
* A desktop-deleted transaction: undo of its edit is a conflict, not a crash.
* Moving money between two categories is all-or-nothing under the guard.
* Out-of-order toggles (undo the middle entry) never overwrite a later value.
