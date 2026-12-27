# Dollar Duty

The budget engine and command line behind [Dollar Duty](https://dollarduty.org). It reads and writes YNAB 4 budgets in your own Dropbox, so YNAB 4 and Dollar Duty can share one, and imports from nYNAB and Actual Budget.

An independent project, not made by, affiliated with or endorsed by YNAB or Dropbox.

## Use it

```sh
npx -y dollar-duty@latest setup
```

More in [npm/README.md](npm/README.md).

## Work on it

Needs the Node version in `.nvmrc`.

```sh
npm install
npm run duty -- help
npm test
```

| Folder | What it holds |
|---|---|
| `src/engine/core` | Money, dates, schedules, the budget math |
| `src/engine/sync` | YNAB 4's files, and merging the changes of several devices |
| `src/engine/budget` | An open budget: what the screens read, every change, undo |
| `src/engine/import` | Bringing in budgets from nYNAB and Actual Budget |
| `src/engine/agent` | Every command, as data: its name, its input, what it does |
| `src/adapters` | Dropbox, local folders, Node |
| `src/cli` | The `duty` command |
| `plugins` | Example plugins |
| `docs` | What the engine must do, in plain rules |

## Extend it

A plugin is one `.mjs` file in `~/.dollar-duty/plugins` that adds a command. `npm run duty -- plugins` explains how, and [`plugins/subscriptions.mjs`](plugins/subscriptions.mjs) is a complete one. A plugin runs with your full access to your computer: only add ones you trust.

## Rules for changes

YNAB 4 must always be able to open what this writes. Before changing anything in `src/engine/sync` or `src/engine/core/math.ts`, read `docs/`, and run the golden tests (`test/golden.test.ts`): their expected results were made by YNAB 4 itself. Never edit them by hand, and never copy YNAB 4's code.

Copyright (C) 2026 Dollar Duty contributors. Licensed under the [GNU Affero General Public License](LICENSE), version 3 or later: you may use, change and share this, and if you share a changed version, or let people use one over a network, you must offer them its source under the same license.

Some code is adapted from Toolkit for YNAB and Actual Budget (MIT): see [the notices](public/third-party-notices.txt). The sample budget the tests use is from php-ynab4: see [its notice](test/fixtures/LICENSE-php-ynab4.txt).
