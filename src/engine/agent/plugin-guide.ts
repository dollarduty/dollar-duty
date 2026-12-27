// How to write a plugin, as the command line prints it (`duty plugins`), so an assistant that has only the published
// package can write one.
import { ALL_COMMANDS } from './apply';
import { PLUGIN_API } from './plugin';

const names = (writes: boolean) =>
  ALL_COMMANDS.filter((c) => (writes ? c.inPlans : !c.writes))
    .map((c) => c.name)
    .join(', ');

export const pluginGuide = (): string => `Writing a Dollar Duty plugin

A plugin adds commands. It is one JavaScript file (.mjs) in the plugins folder, whose default export is a plain object.
It needs no build and no package: everything it uses is handed to it.
\`\`\`js
export default {
  api: ${PLUGIN_API},
  name: 'sweep',
  commands: [{
    name: 'sweep',
    about: 'moves what is left in one category to another',
    writes: true,
    inputs: {
      from: { from: 'word', shown: '<from>', need: 'category to take from' },
      to: { from: 'word', shown: '<to>', need: 'category to give to' },
    },
    async run(budget, { from, to }) {
      const month = budget.today.slice(0, 7);
      const { categories } = await budget.run('budget', { month });
      const left = categories.find((c) => c.name === from)?.available ?? 0;
      if (left <= 0) return { summary: \`Nothing left in \${from}.\` };
      await budget.run('move-money', { month, from, to, amount: String(left) });
      return { summary: \`Moved \${budget.money(left)} from \${from} to \${to}.\`, moved: left };
    },
  }],
};
\`\`\`
\`run\` is given the budget and the inputs, and gives at least a summary for a person; anything else it gives is plain JSON
values, shown with --json. It may be async.

The budget:
- today: the day, YYYY-MM-DD.
- money(amount): the amount as this budget writes money.
- ledger: accounts, groups, categories, payees, transactions and schedules, each a list, with names beside ids. Amounts
  are numbers, money out negative. ledger.account(id), .category(id), .payee(id) and .transaction(id) find one, and
  ledger.budgeted(month, categoryId) gives what a category was given.
- run(command, fields): any of these commands, with the fields its plan step has (see \`guide\`), giving what it gives with --json.
  To read: ${names(false)}.
  To change, with writes: true on the command: ${names(true)}.
  All the changes one command makes are one backup and one undo. If it throws, or with --dry-run, none is made, so a plugin
  needs no code for either.
  A change that fails partway fails the whole command, even when the plugin catches the error.

Inputs, by name; each has \`from\`, \`shown\` (how help shows it) and, when it can't be left out, \`need\` (what it is called when missing):
- word: the next word. words: all that are left, as one text. list: all that are left, as a list.
- option, with option: 'name': --name value. flag, with on: 'name' and maybe off: 'other': true, or false for --other.
- json, with key: 'rows': a JSON file, or - for stdin. file: a file, as { name, bytes }.

A plugin runs with all the rights of the person who runs duty: only put a file there that you wrote or have read.
A plugin that can't be loaded says why and takes nothing else with it.`;
