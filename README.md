# Dollar Duty

The app at [dollarduty.org](https://dollarduty.org), for the phone and the desktop, with its budget engine and command line. It reads and writes YNAB 4 budgets in your own Dropbox, so YNAB 4 and Dollar Duty can share one, and imports from nYNAB and Actual Budget.

An independent project, not made by, affiliated with or endorsed by YNAB or Dropbox.

## Usage

1. **On your iPhone or iPad**, open the site in Safari, tap *Share → Add to Home Screen*, then open Dollar Duty from its icon and tap *Open or create a budget* there and sign in with Dropbox. Adding it to the Home Screen first avoids signing in twice and adding a second device.
2. **On a computer**, open the site, tap *Open or create a budget* and sign in with Dropbox.
3. Dollar Duty opens the most recently synced budget in your Dropbox `/YNAB` folder. To open another, use the budget name menu on desktop or *More → Settings → Budget* on your phone.

## Before using it on your real budget
Make a copy of your budget folder and try the app against the copy first: open the copy in YNAB4 on your computer, add a transaction from the phone, and check it appears after YNAB4 syncs. YNAB4 also keeps its own `.y4backup` files in the budget folder.

## From the command line

```sh
npx -y dollar-duty@latest setup
```

More in [npm/README.md](npm/README.md).

## Work on it

Needs the Node version in `.nvmrc`.

```sh
npm install
npm run dev             # then open /demo on a phone-sized window, /demo/budget for the desktop
npm run duty -- help
npm test
```

The demo needs no account. To sign in to Dropbox, [make a Dropbox app](https://www.dropbox.com/developers/apps) with your address as its redirect URI, and put its key in `.env.local` as `VITE_DROPBOX_APP_KEY`.

| Folder | What it holds |
|---|---|
| `src/engine/core` | Money, dates, schedules, the budget math |
| `src/engine/sync` | YNAB 4's files, and merging the changes of several devices |
| `src/engine/budget/model` | A budget's rows, figures and values: the shapes the parts below share |
| `src/engine/budget/plan` | Targets, loans, Quick Budget, Auto-Assign, filters and views |
| `src/engine/budget/changes` | Every change a person can make, and undo |
| `src/engine/budget/view` | What the screens read, search included |
| `src/engine/budget/reports` | The reports and exports |
| `src/engine/budget/session` | An open budget on this device, and its syncs |
| `src/engine/import` | Bringing in budgets from nYNAB and Actual Budget |
| `src/engine/agent` | Every command, as data: its name, its input, what it does |
| `src/adapters` | Dropbox, local folders, Node |
| `src/cli` | The `duty` command |
| `src/theme` | The colours, and how they are worked out |
| `src/views` | What both views share |
| `src/ui` | The phone's view: `kit` its controls, `tabs` its pages, `sheets` what opens over them |
| `src/desktop` | The desktop's view: `kit` its controls, a folder for each page, `model` what they work out |
| `worker` | The site's server: it takes the feedback people send |
| `test`, `harness` | The tests: `npm test`, `npm run test:stories`, `npm run test:e2e` |
| `plugins` | Example plugins |
| `docs` | What the engine must do, in plain rules |

## Extend it

A plugin is one `.mjs` file in `~/.dollar-duty/plugins` that adds a command. `npm run duty -- plugins` explains how, and [`plugins/subscriptions.mjs`](plugins/subscriptions.mjs) is a complete one. A plugin runs with your full access to your computer: only add ones you trust.

## Rules for changes

What each folder may import is one map, in `test/support/layer-map.ts`, which `test/architecture.test.ts` enforces. The parts of `src/engine/budget` stand each on those listed above it, and are imported by their index only. Fix code to fit the map, rather than the map to fit code.

[CONTRIBUTING.md](CONTRIBUTING.md) says how to send one. Report security problems privately, as [SECURITY.md](SECURITY.md) says.

YNAB 4 must always be able to open what this writes. Before changing anything in `src/engine/sync` or `src/engine/core/math.ts`, read `docs/`, and run the golden tests (`test/golden.test.ts`): their expected results were made by YNAB 4 itself. Never edit them by hand, and never copy YNAB 4's code.

Copyright (C) 2026 Dollar Duty contributors. Licensed under the [GNU Affero General Public License](LICENSE), version 3 or later: you may use, change and share this, and if you share a changed version, or let people use one over a network, you must offer them its source under the same license.

The Dollar Duty name, logo, mascot and artwork are not under that license: see [BRAND.md](BRAND.md). A version you change and share needs its own.

Some code is adapted from Toolkit for YNAB and Actual Budget (MIT): see [the notices](public/third-party-notices.txt). The sample budget the tests use is from php-ynab4: see [its notice](test/fixtures/LICENSE-php-ynab4.txt).
