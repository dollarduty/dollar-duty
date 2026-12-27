# Engine specs

What the engine must do where YNAB 4 and Dollar Duty have to agree, as rules anyone can implement. They describe results, not
code. The code for each is written from its spec by someone who has not seen YNAB 4's code or the code being replaced; tests say
whether it is right, and a failure is reported as "expected X, got Y".

| Spec | Code |
|---|---|
| `schedules.md` | `src/engine/core/schedule.ts` |
| `quick-budget.md` | `src/engine/budget/plan/quick-budget.ts` |
| `import-files.md` | `src/engine/core/import-file.ts` |
| `import-matching.md` | `src/engine/core/import-match.ts` |
| `../sync/06-merge-rules.md` (done first, 2026-12-27) | `src/engine/sync/{vv,merge,gather,children,undo,replica}.ts`, `src/engine/core/room.ts` |

Names stored in the files (frequencies, field names, ids) and lists of currencies and formats are the interface: they are kept as they are.
