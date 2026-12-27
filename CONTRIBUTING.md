# Contributing

Dollar Duty edits people's real budgets, in files YNAB 4 also reads. One wrong number or one file YNAB 4 can't open costs more than any feature is worth, so changes are judged on that first.

## Before you start

- **A bug:** open an issue with what you did, what you expected and what you got. Never attach your real budget: make the problem happen on the demo or a new budget. If it lost or damaged data, or is a security problem, read [SECURITY.md](SECURITY.md) first.
- **A small fix:** send a pull request.
- **A feature, or anything that changes what is written to a budget:** open an issue before writing code, so we can agree on what it should do.

## Set up

You need the Node version in `.nvmrc`.

```sh
npm install
npm run dev      # then open /demo for the phone's view, /demo/budget for the desktop's
```

The demo needs no account and touches no files. [README.md](README.md#work-on-it) says what each folder holds and how to sign in to Dropbox. If you do, use a copy of a budget, never the one you rely on.

## Rules

- **Every fix has a test** that fails before it and passes after.
- **Fixtures use made-up names and figures.** Never put a real budget in this repo.
- **Never copy YNAB 4's code**, or write from it. Describe what YNAB 4 does from the outside, as `docs/engine-spec` does.
- **Never edit a golden by hand.** The files in `test/fixtures/golden` are what YNAB 4 itself answered.
- **Before changing `src/engine/sync` or `src/engine/core/math.ts`**, read `docs/sync` and run `npx vitest run --project unit test/golden.test.ts`.
- **Folders import only what the map allows.** The map is in `test/support/layer-map.ts`, and `test/architecture.test.ts` enforces it; changing it is a design decision, so ask first.

## Before you send it

```sh
npm run format
npm run types
npm run lint
npm test
```

If you changed a screen, also run these. They need browsers, installed once with `npx playwright install chromium webkit`:

```sh
npm run test:stories
npm run test:e2e
```

GitHub runs all of them on every pull request. Say in it what you checked, and on which view.

## What isn't here

Two things the maintainers use are not in this repo. You need neither to build, test or change the app:

- **The oracle**, a program that runs YNAB 4 itself and records its answers as goldens. It needs a copy of YNAB 4. If your change needs a new golden, say so in the issue and a maintainer will make it.
- **The artwork tools**, which draw the icons, launch pictures and landing page. Their results are in `public` and `src/assets`. If your change makes a picture out of date, say so in the pull request. The artwork has [terms of its own](BRAND.md).
