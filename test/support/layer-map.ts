// The shape of src lives here, in one map, and nowhere else: test/architecture.test.ts holds src to it. No vitest here, so a
// tool can read the map too.
import ts from 'typescript';

// The three layers of src: engine (the budget, true anywhere), adapters (where bytes live), ui (what the thumb
// touches). The engine sees neither of the others; the screens never reach a platform except through main.tsx.
// Each folder lists the only other folders it may import; its own files are always allowed. A folder named in
// `types` may be imported only with `import type`. A folder with a `door` is imported by its index alone, never by the
// files beside it. The map says what is so: a line nothing uses any more fails too, so no permission outlives its need.
// Changing this map is a design decision: edit it on purpose.
export type Rule = { may: string[]; types?: string[]; packages?: string[]; door?: true };
export const LAYERS: Record<string, Rule> = {
  'engine/core': { may: [] },
  'engine/kv': { may: [] },
  'engine/sync': { may: [] },
  'engine/prefs': { may: ['engine/kv'], types: ['engine/bank'] },
  // A budget, in eight parts. Each stands only on those above it here, so what a change writes can't come to depend on a
  // report, nor a report on the sync.
  // Its rows, figures and values: the shapes the other seven are written in.
  'engine/budget/model': { door: true, may: ['engine/core'], types: ['engine/sync'] },
  // What its plan asks and offers: targets, loans, Quick Budget, Auto-Assign, the Budget screen's filters and views.
  'engine/budget/plan': { door: true, may: ['engine/core', 'engine/budget/model'], types: ['engine/sync'] },
  // What its figures add up to: a group's month, a card's, a register's balances. One place, so every view's totals agree.
  'engine/budget/totals': { door: true, may: ['engine/core', 'engine/budget/plan'], types: ['engine/budget/model'] },
  // Every change a person can make, and the log that keeps, undoes and sends them.
  'engine/budget/changes': {
    door: true,
    may: ['engine/core', 'engine/sync', 'engine/budget/model', 'engine/budget/plan'],
  },
  // The budget read for the screens, with the changes waiting on this device in it.
  'engine/budget/view': {
    door: true,
    may: ['engine/core', 'engine/budget/model', 'engine/budget/plan', 'engine/budget/changes'],
    types: ['engine/sync'],
  },
  // The reports, their filters, and the exports.
  'engine/budget/reports': {
    door: true,
    may: ['engine/core', 'engine/budget/changes', 'engine/budget/view'],
    types: ['engine/sync', 'engine/budget/model'],
  },
  // The figures the reports' charts draw, worked out from a report's rows.
  'engine/budget/charts': { door: true, may: ['engine/core', 'engine/budget/totals', 'engine/budget/reports'] },
  // A budget open on this device: what the device keeps, its syncs, and OpenBudget. Only what starts the app (the roots,
  // the command line, the adapters) runs it; the screens are handed one, and know its types.
  'engine/budget/session': {
    door: true,
    may: [
      'engine/core',
      'engine/kv',
      'engine/sync',
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/budget/reports',
    ],
  },
  // Budgets made from another app's (new YNAB, Actual). Builds the budget's own records and hands them to it (Budgets.importBudget);
  // the budget knows no other app, so a new source is one more file here.
  'engine/import': {
    door: true,
    may: ['engine/core', 'engine/sync', 'engine/budget/model', 'engine/budget/changes'],
    types: ['engine/budget/session'],
  },
  'engine/words': {
    may: [],
    types: ['engine/budget/model', 'engine/budget/reports', 'engine/budget/session', 'engine/import'],
  },
  // One set of editing rules for both views: typed amounts, splits, and the Change each act makes.
  'engine/edit': {
    door: true,
    may: ['engine/core', 'engine/budget/model', 'engine/budget/plan', 'engine/budget/changes'],
    types: ['engine/budget/session'],
  },
  // Import from Bank: SimpleFIN asked for a bank's transactions, and what the device keeps for it. No platform: the host
  // hands it the storage, the network and the clock, and the screens call the one the host made (Device.bank).
  'engine/bank': {
    door: true,
    may: ['engine/budget/changes', 'engine/edit'],
    types: ['engine/core', 'engine/kv'],
  },
  // What an AI agent (or a person) can ask of a budget, as plain commands with JSON in and out: read, add, reconcile,
  // budget, undo. One set for every way in (the command line now, a local MCP server later), and the same editing rules
  // the screens use, so an agent's writes are a device's writes like any other. No platform: the host hands it the budget.
  'engine/agent': {
    door: true,
    may: [
      'engine/core',
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/changes',
      'engine/import',
      'engine/words',
      'engine/edit',
    ],
    types: ['engine/budget/view', 'engine/budget/reports', 'engine/budget/session'],
  },

  'adapters/dropbox': { may: ['engine/sync'], types: ['engine/kv'] },
  'adapters/local': { may: ['engine/sync'], packages: ['node:'] },
  'adapters/connector': { may: ['engine/sync'], packages: ['node:'] },
  'adapters/browser': {
    may: [
      'engine/kv',
      'engine/sync',
      'engine/prefs',
      'engine/budget/model',
      'engine/budget/session',
      'engine/bank',
      'adapters/dropbox',
    ],
  },
  'adapters/node': {
    may: ['engine/budget/session', 'adapters/dropbox', 'adapters/local', 'adapters/connector'],
    types: ['engine/kv', 'engine/sync'],
    packages: ['node:'],
  },

  // The `duty` command line: the composition root of the second host. It reads the arguments, makes the
  // budget from this Mac's Env (adapters/node: Dropbox, a local folder or an assistant's connector), runs an engine/agent command and prints it.
  // It holds no budget rules of its own: those live in engine/agent, where a future MCP server reaches them too.
  cli: {
    may: ['engine/budget/model', 'engine/budget/session', 'engine/words', 'engine/agent', 'adapters/node'],
    packages: ['node:'],
  },

  feedback: { may: [] },
  // The palette and the rules that make every colour from it (npm run theme). Plain data and maths: the screens read
  // the few colours a script needs (the status bar, the flags) from here, and the stylesheets get the rest generated.
  theme: { may: [] },

  // What both views share for moving between them: the offer of the other view, and the edits it waits for.
  views: { may: ['engine/prefs'], packages: ['react'] },

  'ui/kit': { may: ['theme'], packages: ['react', 'react-dom'] },
  'ui/context': { may: ['engine/prefs', 'engine/budget/model'], types: ['engine/budget/session'], packages: ['react'] },
  'ui/sheets/pickers': {
    may: [
      'engine/prefs',
      'engine/budget/model',
      'engine/budget/changes',
      'engine/import',
      'engine/words',
      'engine/edit',
      'views',
      'ui/context',
      'ui/kit',
    ],
    types: ['engine/budget/session'],
    packages: ['react'],
  },
  'ui/sheets/entry': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/budget/reports',
      'engine/words',
      'engine/edit',
      'ui/context',
      'ui/kit',
      'ui/sheets/pickers',
    ],
    types: ['engine/budget/session'],
    packages: ['react', 'react-dom'],
  },
  'ui/sheets/settings': {
    may: [
      'engine/prefs',
      'engine/words',
      'engine/bank',
      'engine/edit',
      'feedback',
      'views',
      'ui/context',
      'ui/kit',
      'ui/sheets/pickers',
    ],
    types: ['engine/budget/model', 'engine/budget/session', 'ui/landing'],
    packages: ['react', 'react-dom'],
  },
  'ui/tabs/budget': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/totals',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/budget/reports',
      'engine/words',
      'engine/edit',
      'ui/context',
      'ui/kit',
      'ui/sheets/entry',
      'ui/sheets/pickers',
    ],
    types: ['engine/budget/session'],
    packages: ['react', 'react-dom'],
  },
  'ui/tabs/activity': {
    may: ['engine/budget/model', 'engine/budget/changes', 'engine/edit', 'ui/context', 'ui/kit', 'ui/sheets/entry'],
    types: ['engine/budget/session'],
    packages: ['react'],
  },
  'ui/tabs/reports': {
    may: [
      'engine/budget/model',
      'engine/budget/view',
      'engine/budget/reports',
      'engine/words',
      'ui/context',
      'ui/kit',
      'ui/sheets/entry',
      'ui/sheets/pickers',
    ],
    types: ['engine/budget/session'],
    packages: ['react'],
  },
  'ui/tabs/accounts': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/view',
      'engine/words',
      'engine/bank',
      'engine/edit',
      'ui/context',
      'ui/kit',
      'ui/sheets/entry',
    ],
    types: ['engine/budget/session', 'engine/budget/changes'],
    packages: ['react'],
  },
  // The landing page (the signed-out first screen): only its own pictures and the brand's mark.
  'ui/landing': { may: [], packages: ['react'] },
  'ui/shell': {
    may: [
      'engine/prefs',
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/words',
      'theme',
      'views',
      'ui/context',
      'ui/kit',
      'ui/landing',
      'ui/sheets/entry',
      'ui/sheets/pickers',
      'ui/sheets/settings',
      'ui/tabs/accounts',
      'ui/tabs/activity',
      'ui/tabs/budget',
      'ui/tabs/reports',
    ],
    types: ['engine/budget/session'],
    packages: ['react', 'react-dom'],
  },

  // The desktop UI (/desktop/): React 19 over the same engine, never through the phone's screens. Its own components
  // (desktop/kit) know nothing of the budget but how money is typed; desktop/model is plain functions (tested without a
  // screen); desktop/data is the one place a screen meets the open budget. Listed before 'desktop', which is the entry.
  'desktop/model': {
    may: [
      'engine/prefs',
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/totals',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/budget/reports',
      'engine/words',
      'engine/edit',
    ],
    types: ['engine/budget/charts', 'engine/budget/session'],
  },
  'desktop/data': {
    may: ['engine/prefs', 'engine/budget/plan', 'desktop/model'],
    types: ['engine/budget/changes', 'engine/budget/session'],
    packages: ['react'],
  },
  // The desktop's own components: react-aria underneath, typed money read by engine/edit.
  'desktop/kit': {
    may: ['engine/edit', 'desktop/model'],
    types: ['engine/budget/model'],
    packages: ['react', 'react-aria-components', 'react-dom'],
  },
  'desktop/ui': {
    may: ['engine/budget/model', 'engine/budget/view', 'engine/edit', 'desktop/data', 'desktop/kit', 'desktop/model'],
    types: ['engine/budget/reports'],
    packages: ['@emotion/css', 'react', 'react-aria-components', 'react-dom'],
  },
  'desktop/budget': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/totals',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/edit',
      'desktop/data',
      'desktop/kit',
      'desktop/model',
      'desktop/ui',
    ],
    types: ['engine/budget/session'],
    packages: ['@emotion/css', 'react'],
  },
  // The app hands the register the schedule editor its scheduled rows open, so neither page imports the other.
  'desktop/accounts': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/totals',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/words',
      'engine/bank',
      'engine/edit',
      'views',
      'desktop/data',
      'desktop/kit',
      'desktop/model',
      'desktop/ui',
    ],
    packages: ['@emotion/css', 'react'],
  },
  'desktop/schedules': {
    may: [
      'engine/budget/model',
      'engine/budget/view',
      'engine/edit',
      'desktop/data',
      'desktop/kit',
      'desktop/model',
      'desktop/ui',
    ],
    types: ['engine/budget/changes'],
    packages: ['@emotion/css', 'react'],
  },
  'desktop/payees': {
    may: [
      'engine/budget/model',
      'engine/budget/changes',
      'engine/edit',
      'desktop/data',
      'desktop/kit',
      'desktop/model',
      'desktop/ui',
    ],
    packages: ['react'],
  },
  'desktop/reports': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/totals',
      'engine/budget/view',
      'engine/budget/reports',
      'engine/budget/charts',
      'engine/words',
      'views',
      'desktop/data',
      'desktop/kit',
      'desktop/model',
      'desktop/ui',
    ],
    packages: ['react', 'recharts'],
  },
  'desktop/app': {
    may: [
      'engine/prefs',
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/import',
      'engine/words',
      'engine/bank',
      'engine/edit',
      'feedback',
      'views',
      'desktop/accounts',
      'desktop/budget',
      'desktop/data',
      'desktop/kit',
      'desktop/model',
      'desktop/payees',
      'desktop/reports',
      'desktop/schedules',
      'desktop/ui',
    ],
    types: ['engine/budget/reports', 'engine/budget/session'],
    packages: ['react'],
  },
  // The desktop's composition root, as main.tsx is the phone's: the one desktop file that reaches the browser adapter.
  desktop: {
    may: ['engine/prefs', 'engine/budget/session', 'adapters/browser', 'desktop/app', 'desktop/data', 'desktop/model'],
    packages: ['react', 'react-dom'],
  },
};
// The stories (any *.stories.tsx, and the budgets and providers they share in ui/fixtures) are the UI's test harness.
// They may draw anything in ui and read the engine, and reach a platform only through the demo budget. Nothing else
// imports them, so main.tsx never reaches one and the build never ships one (the build test below checks the output).
export const STORIES = 'stories';
// The desktop's stories (src/desktop/stories): the real desktop over the same story
// budgets. They may draw any desktop folder and the story fixtures, mount React, and nothing imports them.
export const DESKTOP_STORIES = 'desktop/stories';
// main.tsx and the stylesheets sit at the root: the one place that wires a platform to the screens.
export const ROOT = '';
// A file may carry Vite's query for how to load it (`sketches.svg?no-inline`).
export const ASSETS = /\.(css|json|svg|png|ybprofile|yfull|ydiff)(\?[\w-]+)?$|\/demo-budget\//;

/** The map folder a path under src belongs to, '' for a root file, null for a folder the map does not know. */
export function owner(path: string): string | null {
  if (path.startsWith(`${DESKTOP_STORIES}/`)) return DESKTOP_STORIES;
  if (/\.stories(\.tsx)?$/.test(path) || path.startsWith('ui/fixtures/')) return STORIES;
  if (!path.includes('/')) return ROOT;
  return Object.keys(LAYERS).find((folder) => path === folder || path.startsWith(`${folder}/`)) ?? null;
}

export type Import = { spec: string; typeOnly: boolean };
/** Every module a source names: imports and re-exports, import() and `typeof import()`. `typeOnly` when only types are taken. */
export function importsOf(source: string): Import[] {
  const found: Import[] = [];
  const add = (spec: ts.Node | undefined, typeOnly: boolean) => {
    if (spec && ts.isStringLiteralLike(spec)) found.push({ spec: spec.text, typeOnly });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const names = node.importClause?.namedBindings;
      const eachType =
        !!names &&
        ts.isNamedImports(names) &&
        !node.importClause?.name &&
        names.elements.length > 0 &&
        names.elements.every((e) => e.isTypeOnly);
      add(node.moduleSpecifier, eachType || !!node.importClause?.isTypeOnly);
    } else if (ts.isExportDeclaration(node)) {
      const names = node.exportClause;
      add(
        node.moduleSpecifier,
        node.isTypeOnly ||
          (!!names &&
            ts.isNamedExports(names) &&
            names.elements.length > 0 &&
            names.elements.every((e) => e.isTypeOnly)),
      );
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      add(node.arguments[0], false);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal, true);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest));
  return found;
}
