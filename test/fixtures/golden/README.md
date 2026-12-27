# Golden files: what YNAB4 desktop said

Each folder here is one case whose numbers, CSV export and sync result YNAB4 desktop's own code produced. They are
desktop's output, not ours: **never edit one by hand, and never derive one from Budget 4's output.** They exist so the
ordinary `npm test` can check Budget 4 against desktop on a machine with no AIR, no Java and no Mac.

They are made and re-verified on a Mac with `harness/golden.ts` (`npm run golden:make`, `npm run golden`), which runs the
vendored YNAB4 through the oracle (`oracle/`). The replay is `test/golden.test.ts`, plain Vitest.

## A case

```
<case>/
  case.json              the input, desktop's actions, Budget 4's writes, the month judged, and which desktop made it
  input/                 only when the case starts from a folder of its own; a repository fixture is referenced instead
  before/                only for a conflict case: what desktop wrote before Budget 4's own writes (actionsFirst)
  after/                 the files desktop wrote, by path: its .ydiff/.yfull/.ydevice, overlaid on the input
  expected.json          desktop's numbers for the months this case judges, and its clean/error lines
  expected.csv           desktop's Budget.csv, byte for byte
  expected-register.csv  desktop's Register.csv, byte for byte
```

`case.json`:

```json
{
  "name": "two-fixture",
  "from": "Two~D293CE43.ynab4",
  "actions": null,
  "phoneWrites": { "name": "Golden phone", "seed": 11, "changes": [ ] },
  "actionsFirst": true,
  "month": "2025-11",
  "madeBy": { "commit": "…", "date": "2026-10-26", "oracleSha256": "…", "ynab4Sha256": "…", "flexSha256": "…" }
}
```

- `from` or `input/`: where the folder starts. A fixture is preferred, so the repository stays small.
- `actions`: what desktop did, with the oracle's own `Action`s (see `harness/oracle-types.ts`). The replay does not re-run
  them; `after/` holds what they produced.
- `phoneWrites`: what Budget 4 did instead, through its own change API (`src/engine/budget`'s `Change`), with a seeded id
  generator so the same run happens again. The replay re-runs these. An id the app has not made yet is written
  `"$created:<entityType>:<n>"` (the nth new entity of that type), so a case can edit or delete what it made without
  knowing the app's GUIDs.
- `actionsFirst`: desktop's actions run first and their save is kept in `before/`, which the phone then imports. This is
  how a two-device conflict case starts.
- `month`: the month Budget 4 is judged at (`readBudget`'s fourth argument). Nothing here depends on today's date.
- `madeBy`: the commit, day and the SHA-256 of the desktop app, the Flex SDK and the built oracle. It says which desktop
  made the golden; it is not a test of the current checkout.
- `knownBad`: one line, when Budget 4 still disagrees with desktop. The replay then asserts the check **still fails**, so
  a fix is noticed instead of being absorbed silently. For a case with `phoneWrites` that check is the sync state (the
  numbers can still agree); for one without, it is the numbers and CSV. A known-bad case is a found bug, not a disabled
  test. Every kind of write, and every gap with its reason, is listed in `COVERAGE.md`.

## Why `expected.json` is not the whole oracle report

The oracle reports every monthly budget desktop holds: 113 months, about 250 KB per case. A case keeps the months from
desktop's **first month that holds any money** through **12 months after** the case's `month` (the phone's future
months, `view.ts`). Months before the budget has data are all zeros and only add size; a month with any number, and
every future month the phone shows, is kept. That is a size decision, not a judge decision: the window is computed from
`month` and desktop's own numbers, so it is the same window every run. All 38 cases are about 4.4 MB of files (5 MB on disk in 4 KB blocks).

## Making and checking one

```
npm run golden:make                       # every case
npm run golden:make -- two-sync           # one
npm run golden:make -- two-sync --accept  # replace a golden whose content changed
npm run golden                            # re-run desktop and compare every golden with what it says now
```

`make` refuses to replace a golden whose content changed unless that case is named with `--accept`, and prints the
numbers that changed first. A changed golden is a decision: it can be a Budget 4 fix landing, a new desktop, or a mistake.
`golden` writes nothing and is the way to re-verify the goldens while a Mac that runs AIR still exists.

## The controls

`test/golden.test.ts` also proves the checks can fail: one changed cent, one dropped row/entity, one dropped transaction
and two swapped category ids, each caught by the same comparer the real tests use. A judge that cannot fail proves
nothing.

## What is never here

Nothing from `~/budget4-corpus` (real budgets) and nothing from `~/Dropbox`. Only the repository's own fixtures, and only
bytes desktop wrote.
