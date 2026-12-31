// `duty setup`: everything a person's AI assistant needs, in one command the home page's setup prompt hands it. Signs in
// to Dropbox in the browser, and gives Claude Code and Codex the Dollar Duty skill, which also lets them run duty without asking each time.
// Everything stays on this computer and in the person's own Dropbox: there is no Dollar Duty server in between.
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

/** The npm package's version (npm/package.json), put in by vite.cli.config.ts; absent when run from the repository. */
declare const __CLI_VERSION__: string | undefined;

const real = (file: string) => {
  try {
    return realpathSync(file);
  } catch {
    return null;
  }
};

/**
 * Whether the running file is the `duty` a plain shell finds: installed with `npm install -g`. A node_modules/.bin on the
 * PATH doesn't count: npx and npm scripts add those for one run only, npx's own download among them.
 */
export function isInstalled(file = process.argv[1], path = process.env.PATH ?? ''): boolean {
  const running = file ? real(file) : null;
  if (!running) return false;
  const first = path
    .split(delimiter)
    .filter((dir) => dir && !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir))
    .find((dir) => existsSync(join(dir, 'duty')));
  if (!first) return false;
  // On Windows npm puts a small script there, beside the node_modules that holds the package.
  return [join(first, 'duty'), join(first, 'node_modules', 'dollar-duty', 'duty.mjs')].some(
    (found) => real(found) === running,
  );
}

/**
 * How assistants are told to run every command: `duty` where it is installed, which starts faster; otherwise the published
 * npm package, by name. Never a script kept in a hidden folder, which assistants' safety checks flag. The package is pinned
 * to the version that is running, so a new release touches nobody's budget until they run setup again.
 */
export const RUN = isInstalled()
  ? 'duty'
  : `npx -y dollar-duty@${typeof __CLI_VERSION__ === 'undefined' ? 'latest' : __CLI_VERSION__}`;

/** The oldest Node the built command line runs on (vite.cli.config.ts builds for it; src/adapters/node/older-node.ts fills in what it lacks). Working on the repository needs package.json's engines. */
const NODE_MAJOR = 18;

export function nodeProblem(version = process.versions.node): string | null {
  const major = Number(version.split('.')[0]);
  return major >= NODE_MAJOR
    ? null
    : `Dollar Duty needs Node ${NODE_MAJOR} or newer; this is Node ${version}. Install the current Node from nodejs.org, then run setup again.`;
}

/** The skill, as Claude Code and Codex read it (SKILL.md with a name and description). */
export function skillText(): string {
  return `---
name: dollar-duty
description: Keep the person's budget in Dollar Duty (a YNAB4 budget in their Dropbox) - set one up by importing from nYNAB (the web and phone YNAB) or Actual Budget, or from bank statements, screenshots or a chat; add, categorize and edit transactions; assign money; set targets; reconcile; spending, runway and upcoming reports; undo. Use whenever they ask about their budget, money, spending or Dollar Duty.
allowed-tools: Bash(${RUN}:*)
---

# Dollar Duty

Run every command as \`${RUN} <command> …\` (the dollar-duty package on npm), one command
at a time, never joined with \`&&\`. Start with
\`${RUN} guide\`: it is the full playbook (how to import a budget or a statement, budget, reconcile and undo).
\`${RUN} help\` lists every command and its options.

- \`${RUN} budgets\` lists the person's budgets; \`create-budget "<name>" --currency <ISO>\` makes a new one (ask
  first whether they are used to budgeting in nYNAB: if so, add \`--rules new-ynab\`, as it can't be changed later), and
  \`use <name>\` picks which one commands work on. Commands then need no budget argument.
- Coming from another app? \`import <file>\` takes an Actual Budget export (.zip) or an nYNAB plan (.json), and
  \`import --ynab --token-clipboard\` reads a plan straight from nYNAB. It needs an access token: the guide has the steps
  to walk them through making one. Never have them paste it in the chat.
  A YNAB4 budget needs no import: it opens from their Dropbox. Read the guide's part on it first.
- Not signed in? \`${RUN} sign-in\` opens Dropbox in the browser; the person clicks Allow. If their browser is on
  another computer, \`sign-in --start\` prints a page for them to open; when they give you its one-time code, \`sign-in --finish <code>\`.
- Signing in is the recommended way. Without it, \`setup --folder\` works on the Dropbox app's folder on this computer, and
  \`setup --folder <dir>\` on another folder that contains \`YNAB/\`. It is remembered: then there is no sign-in to ask for,
  and \`sign-in\` switches back to Dropbox. The folder has to finish syncing before the budget is first used from another
  computer.
- In Muse, never sign in: its network refuses that. \`${RUN} setup\` uses Muse's own Dropbox connector instead. The
  guide's part on Muse has the rest.
- Several things to look up? Ask for them together: \`${RUN} read "accounts" "budget 2026-12"\`, each command in
  quotes. It syncs once, so it is far faster than one command each.
- Several changes at once go in one JSON plan, \`${RUN} apply <plan.json>\`: far faster than one command each.
- Act, don't ask for approval: every write is one undo batch (\`${RUN} undo\`), with a backup made first. The exception is
  importing a whole budget: show what its --dry-run found and wait for their yes. Otherwise ask only
  when an answer changes money (is this a transfer to their own account? which account is this statement?).
- Read files they give you (statements, screenshots) yourself and pass rows as JSON to \`add-transactions\`. Never
  write budget files yourself.
- Their budget data stays on this computer and in their Dropbox. What you read of it goes to your AI provider, as
  anything they show you does; say so once if they ask about privacy.
- When done, say what you made, the labels you guessed, how to undo, and that they can see it all on their phone at
  https://dollarduty.org, signed in with the same Dropbox.
`;
}

/** The skill folders of the assistants on this computer that read skills: Claude Code's, and Codex's. */
export function skillHomes(home = homedir()): string[] {
  return [join(home, '.claude'), join(home, '.codex')]
    .filter((dir) => existsSync(dir))
    .map((dir) => join(dir, 'skills', 'dollar-duty'));
}

/** Writes the skill into each assistant's skill folder; returns the files written. */
export function installSkill(homes = skillHomes()): string[] {
  return homes.map((dir) => {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'SKILL.md');
    writeFileSync(file, skillText());
    return file;
  });
}
