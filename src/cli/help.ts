// What `help` prints: the command line's own commands, then every other one as it describes itself.
import { type Command, type Section, usageOf } from '../engine/agent';
import { RUN } from './setup';

const TITLES: Record<Section, string> = {
  read: 'Read:',
  write: 'Write (all take --dry-run and --expect <version>):',
  reconcile: 'Reconcile:',
  reports: 'Reports:',
  plugins: 'From your plugins:',
};

const lineOf = (c: Command) => [`  ${usageOf(c)}`, `              ${c.about}`];

export function usage(commands: readonly Command[]): string {
  return [
    'Dollar Duty — duty',
    '',
    `Usage: duty <command> [--json] [--dry-run] [--budget <name>] [args]      (run as: ${RUN} <command>)`,
    '       duty guide',
    '',
    'Set up:',
    '  setup                         sign in to Dropbox, give your assistant the skill',
    '  setup --start                 the same when your browser is on another computer (or the assistant is in the cloud):',
    '  setup --finish <code>         print the page to open, then finish with the code Dropbox shows',
    '  setup --folder [<dir>]        no sign-in: work on a folder on this disk, remembered. Without <dir>, the Dropbox',
    '              app’s folder. Let it finish syncing before you first use the budget from another computer.',
    '  setup --connector [<program>] no sign-in: for an assistant whose computer can’t sign in to Dropbox but has a Dropbox',
    '              connector of its own. Remembered. In Muse, setup alone does this.',
    '  sign-in                       sign in to Dropbox in the browser (the recommended way; forgets a folder or connector)',
    '  sign-in --start               print the page to open, for a browser on another computer; then, with its code:',
    '  sign-in --finish <code>       (sign-in --paste does both, waiting for the code)',
    '  sign-out',
    '  budgets                       the budgets in your Dropbox, or in the folder',
    '  create-budget <name> [--currency ISO] [--rules new-ynab|ynab4]',
    '  import <file> [--name N] [--dry-run]     a whole budget from another app: an Actual Budget export (.zip) or a new',
    '              YNAB plan (.json). For Actual: [--currency ISO] [--types JSON|file]; for nYNAB: [--rules new-ynab|ynab4]',
    '  import --ynab --token-clipboard [--plan <name>] [--name N] [--rules new-ynab|ynab4] [--dry-run]',
    '              a plan straight from nYNAB, read with the access token the person has just copied (or --token-file <file|->)',
    '  use <name>                    the budget every command works on',
    '',
    'Options for every command: --state <file> (sign-in and device), --folder <dir> (the folder on this disk that contains YNAB/,',
    'for this command).',
    'Each budget command works on the budget in use, or the one --budget names. help --json lists the commands and their inputs.',
    '',
    '  read "<command>" "<command>" ...',
    '              several reads in one run, far faster than one each: read "accounts" "budget 2026-12" "spending --months 3"',
    '  status [category]',
    '              what each category has left this month',
    ...(Object.keys(TITLES) as Section[]).flatMap((section) => {
      const those = commands.filter((c) => c.section === section);
      return those.length ? ['', TITLES[section], ...those.flatMap(lineOf)] : [];
    }),
    '',
    'Other:',
    '  guide',
    '  plugins                       your plugins, and how to write one: a file that adds commands',
    '  help',
    '',
    'There is no category delete, on purpose: hide categories instead (hide-category). Hidden categories keep their',
    'transactions. Every write syncs first, backs up the budget before writing, syncs after, and records an undo batch',
    'beside the budget in this device’s sidecar file.',
  ].join('\n');
}
