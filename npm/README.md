# Dollar Duty

The command line for [Dollar Duty](https://dollarduty.org), a budget app that keeps your budget in your own Dropbox. Use it yourself, or let an AI assistant that can run commands (Claude Code, Codex and others) keep your budget for you.

```sh
npx -y dollar-duty@latest setup
```

Needs Node 18 or newer and a Dropbox account. More at [dollarduty.org](https://dollarduty.org).

## What setup does

1. Opens Dropbox in your browser, where you click Allow. The sign-in is kept in `~/.dollar-duty`. When your browser is on another computer, or the assistant runs in the cloud, run `setup --start` instead: it prints a link to open anywhere, and `npx -y dollar-duty@latest setup --finish <code>` does the rest with the one-time code Dropbox shows.
2. Adds a `dollar-duty` skill for each assistant it finds: Claude Code (`~/.claude/skills`) and Codex (`~/.codex/skills`). For another assistant, Muse among them, `npx -y dollar-duty@latest skill` prints the text to give it. In Claude Code the skill lets the assistant run this package, at the version that ran setup, without asking each time.

On a computer or server you keep using, installing makes each command start faster. Run setup again afterwards, so your assistant uses the installed `duty`:

```sh
npm install -g dollar-duty@latest
duty setup
```

To update, run the same command again (both of them, if you installed it): your assistant stays on the version that last ran setup until you do. Version 1.0 also kept a copy at `~/.dollar-duty/duty.mjs`; nothing uses it now, and you can delete that file. To remove it, delete `~/.dollar-duty` and the `dollar-duty` skill folders, and run `npm uninstall -g dollar-duty` if you installed it.

## A folder instead of signing in

Signing in is the recommended way. If this computer already syncs the budget's folder (with the Dropbox app, say), the command line can work on the folder itself, with no sign-in:

```sh
npx -y dollar-duty@latest setup --folder
```

That takes the folder the Dropbox app reports. For another one, `setup --folder <dir>`: the folder that contains `YNAB/`. Setup remembers it, so later commands need no `--folder`. `sign-in` switches back to Dropbox.

The limit: let the folder finish syncing before you first use the budget from another computer. The command line can't tell whether the upload has finished.

## In Muse

Muse's computer can't finish a Dropbox sign-in of its own, so the command line uses Muse's Dropbox connector instead:

```sh
npx -y dollar-duty@latest setup
```

Setup finds the connector by itself; `setup --connector <program>` names another. Muse asks you to allow the connector to read, write, move and delete. It has no permission for one folder only: what you allow holds for your whole Dropbox. Files it downloads are kept on Muse's computer, in `~/.dollar-duty/connector-files`, until you run `sign-out` or `sign-in`, or set up a folder. Each command takes longer than with a sign-in.

## What it can do

Import a budget from nYNAB or Actual Budget, open a YNAB4 budget, add and categorize transactions, assign money, reconcile, and report on spending. Every change is backed up first and can be undone with `undo`.

```sh
npx -y dollar-duty@latest help
npx -y dollar-duty@latest guide
```

## Privacy

Your budget goes only between the computer that runs this and your own Dropbox (with an assistant in the cloud, that is its computer). What an assistant reads of it goes to the company behind that assistant. [Privacy](https://dollarduty.org/privacy).

An independent project, not made by, affiliated with or endorsed by YNAB or Dropbox. AGPL-3.0-or-later license, with the source at [github.com/dollarduty/dollar-duty](https://github.com/dollarduty/dollar-duty). Code adapted from Toolkit for YNAB and Actual Budget is used under their MIT licenses, included at the top of `duty.mjs`.
