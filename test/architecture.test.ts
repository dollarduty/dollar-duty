// The shape of src lives here, in one map, and nowhere else. Biome bans import cycles and what the engine may not touch (biome.json).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import ts from 'typescript';
import { expect, test } from 'vitest';

const SRC = join(__dirname, '../src');

// The three layers of src: engine (the budget, true anywhere), adapters (where bytes live), ui (what the thumb
// touches). The engine sees neither of the others; the screens never reach a platform except through main.tsx.
// Each folder lists the only other folders it may import; its own files are always allowed. A folder named in
// `types` may be imported only with `import type`. A folder with a `door` is imported by its index alone, never by the
// files beside it. The map says what is so: a line nothing uses any more fails too, so no permission outlives its need.
// Changing this map is a design decision: edit it on purpose.
type Rule = { may: string[]; types?: string[]; packages?: string[]; door?: true };
const ENGINE = ['react', 'react-dom']; // never imported: the engine runs with no screen
const LAYERS: Record<string, Rule> = {
  'engine/core': { may: [] },
  'engine/kv': { may: [] },
  'engine/sync': { may: [] },
  'engine/prefs': { may: ['engine/kv'] },
  // A budget, in six parts. Each stands only on those above it here, so what a change writes can't come to depend on a
  // report, nor a report on the sync.
  // Its rows, figures and values: the shapes the other five are written in.
  'engine/budget/model': { door: true, may: ['engine/core'], types: ['engine/sync'] },
  // What its plan asks and offers: targets, loans, Quick Budget, Auto-Assign, the Budget screen's filters and views.
  'engine/budget/plan': { door: true, may: ['engine/core', 'engine/budget/model'], types: ['engine/sync'] },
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
  'adapters/browser': {
    may: [
      'engine/kv',
      'engine/sync',
      'engine/prefs',
      'engine/budget/model',
      'engine/budget/session',
      'adapters/dropbox',
    ],
  },
  'adapters/node': {
    may: ['engine/budget/session', 'adapters/dropbox', 'adapters/local'],
    types: ['engine/kv', 'engine/sync'],
    packages: ['node:'],
  },

  // The `duty` command line: the composition root of the second host. It reads the arguments, makes the
  // budget from this Mac's Env (adapters/node: Dropbox or a local folder), runs an engine/agent command and prints it.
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
      'engine/budget/changes',
      'engine/budget/view',
      'engine/words',
      'engine/edit',
      'ui/context',
      'ui/kit',
      'ui/sheets/entry',
    ],
    types: ['engine/budget/session'],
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
      'engine/budget/changes',
      'engine/budget/view',
      'engine/budget/reports',
      'engine/words',
      'engine/edit',
    ],
    types: ['engine/budget/session'],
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
    may: ['engine/budget/model', 'engine/budget/view', 'desktop/data', 'desktop/kit', 'desktop/model'],
    types: ['engine/budget/reports'],
    packages: ['@emotion/css', 'react', 'react-aria-components', 'react-dom'],
  },
  'desktop/budget': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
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
  // The app hands the register the schedule editor its scheduled rows open: desktop/schedules reuses the register's cells.
  'desktop/accounts': {
    may: [
      'engine/budget/model',
      'engine/budget/plan',
      'engine/budget/changes',
      'engine/budget/view',
      'engine/words',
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
      'desktop/accounts',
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
      'desktop/accounts',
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
      'engine/budget/view',
      'engine/budget/reports',
      'engine/words',
      'views',
      'desktop/accounts',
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
const STORIES = 'stories';
// The palette and its colour maths too (plain data, no platform).
const STORY_MAY = (to: string) =>
  to.startsWith('engine/') || to.startsWith('ui/') || to === 'feedback' || to === 'theme';
// fast-check makes the generated budgets the stories draw (ui/fixtures/generated.ts).
const STORY_PACKAGES = ['react', 'react-dom', 'storybook', '@storybook', 'fast-check'];
const STORY_DEMO = 'adapters/browser/demo';
// The desktop's stories (src/desktop/stories): the real desktop over the same story
// budgets. They may draw any desktop folder and the story fixtures, mount React, and nothing imports them.
const DESKTOP_STORIES = 'desktop/stories';
const DESKTOP_STORY_PACKAGES = ['react', 'react-dom', 'react-aria-components', 'storybook', '@storybook'];
// main.tsx and the stylesheets sit at the root: the one place that wires a platform to the screens.
const ROOT = '';
// A file may carry Vite's query for how to load it (`sketches.svg?no-inline`).
const ASSETS = /\.(css|json|svg|png|ybprofile|yfull|ydiff)(\?[\w-]+)?$|\/demo-budget\//;

function files(dir: string, only = /\.tsx?$/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, only) : only.test(name) ? [path] : [];
  });
}

/** The map folder a path under src belongs to, '' for a root file, null for a folder the map does not know. */
function owner(path: string): string | null {
  if (path.startsWith(`${DESKTOP_STORIES}/`)) return DESKTOP_STORIES;
  if (/\.stories(\.tsx)?$/.test(path) || path.startsWith('ui/fixtures/')) return STORIES;
  if (!path.includes('/')) return ROOT;
  return Object.keys(LAYERS).find((folder) => path === folder || path.startsWith(`${folder}/`)) ?? null;
}

type Import = { spec: string; typeOnly: boolean };
/** Every module a source names: imports and re-exports, import() and `typeof import()`. `typeOnly` when only types are taken. */
function importsOf(source: string): Import[] {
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

/** The door `target` (relative to src, no extension) goes round: the closed folder it is a file of, or null. */
function roundTheDoor(target: string): string | null {
  const to = owner(target);
  return to && LAYERS[to]?.door && target !== to && target !== `${to}/index` ? to : null;
}

/** Why `file` (relative to src) may not import `spec`, or null when it may. */
function breach(file: string, { spec, typeOnly }: Import): string | null {
  const from = owner(file);
  if (from === null) return `${file} is in a folder the layer map does not name`;
  if (from === DESKTOP_STORIES) {
    if (!spec.startsWith('.'))
      return DESKTOP_STORY_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`))
        ? null
        : `${file}: a desktop story may not import the package ${spec}`;
    const to = owner(relative(SRC, join(SRC, dirname(file), spec)));
    const target = relative(SRC, join(SRC, dirname(file), spec)).replace(/\.tsx?$/, '');
    const door = roundTheDoor(target);
    if (door) return `${file}: ${door} is imported by its index, not ${spec}`;
    if (
      ASSETS.test(target) ||
      to === DESKTOP_STORIES ||
      to === STORIES ||
      to === 'theme' ||
      to?.startsWith('engine/') ||
      (to?.startsWith('desktop') && to !== 'desktop') ||
      target === STORY_DEMO
    )
      return null;
    return `${file}: a desktop story may import the desktop, the story fixtures, the engine and the palette, not ${spec}`;
  }
  if (!spec.startsWith('.')) {
    if (from === ROOT) return null;
    if (from === STORIES)
      return STORY_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`))
        ? null
        : `${file}: a story may not import the package ${spec}`;
    const allowed = LAYERS[from].packages ?? [];
    if (from.startsWith('engine/') && ENGINE.some((p) => spec === p || spec.startsWith(`${p}/`)))
      return `${file}: the engine imports no ${spec}`;
    return allowed.some((p) => spec === p || spec.startsWith(p.endsWith(':') ? p : `${p}/`))
      ? null
      : `${file}: ${from} may not import the package ${spec}`;
  }
  const target = relative(SRC, join(SRC, dirname(file), spec));
  if (target.startsWith('..')) return `${file}: ${spec} reaches outside src`;
  if (ASSETS.test(target)) return null;
  const to = owner(target);
  const door = to !== from && roundTheDoor(target.replace(/\.tsx?$/, ''));
  if (door) return `${file}: ${door} is imported by its index, not ${spec}`;
  if (to === null) return `${file}: ${spec} is in a folder the layer map does not name`;
  if ((to === STORIES || to === DESKTOP_STORIES) && from !== STORIES)
    return `${file}: only stories import stories and fixtures (${spec})`;
  if (from === STORIES) {
    if (to === STORIES || STORY_MAY(to) || target.replace(/\.tsx?$/, '') === STORY_DEMO) return null;
    return `${file}: a story may import ui, the engine and ${STORY_DEMO}, not ${spec}`;
  }
  if (from === ROOT || to === from) return null;
  if (to === ROOT) return `${file}: only the root imports root files (${spec})`;
  if (LAYERS[from].may.includes(to)) return null;
  if (LAYERS[from].types?.includes(to))
    return typeOnly ? null : `${file}: ${from} may import only types from ${to} (${spec})`;
  return `${file}: ${from} may import only ${[...LAYERS[from].may, ...(LAYERS[from].types ?? []).map((t) => `types of ${t}`)].join(', ') || 'its own files'}, not ${spec}`;
}

test('every folder in src is in the layer map', () => {
  const unmapped = [
    ...new Set(
      files(SRC)
        .map((f) => relative(SRC, f))
        .filter((f) => owner(f) === null)
        .map((f) => dirname(f)),
    ),
  ];
  expect(unmapped).toEqual([]);
});

test('every import in src follows the layer map', () => {
  const broken = files(SRC).flatMap((f) => {
    const file = relative(SRC, f);
    return importsOf(readFileSync(f, 'utf8')).flatMap((i) => breach(file, i) ?? []);
  });
  expect(broken).toEqual([]);
});

/** What each folder really imports: 'type' when only types are taken, 'run' when any of it runs. Packages under their map name. */
function used(): Map<string, Map<string, 'type' | 'run'>> {
  const all = new Map<string, Map<string, 'type' | 'run'>>();
  for (const f of files(SRC)) {
    const file = relative(SRC, f);
    const from = owner(file);
    if (!from || !LAYERS[from]) continue;
    const mine = all.get(from) ?? new Map<string, 'type' | 'run'>();
    all.set(from, mine);
    for (const { spec, typeOnly } of importsOf(readFileSync(f, 'utf8'))) {
      const target = relative(SRC, join(SRC, dirname(file), spec));
      const to: string | null | undefined = spec.startsWith('.')
        ? ASSETS.test(target)
          ? null
          : owner(target)
        : LAYERS[from].packages?.find((p) => spec === p || spec.startsWith(p.endsWith(':') ? p : `${p}/`));
      if (to && to !== from) mine.set(to, typeOnly && mine.get(to) !== 'run' ? 'type' : 'run');
    }
  }
  return all;
}

test('the map allows nothing that is not used', () => {
  const all = used();
  const idle = Object.entries(LAYERS).flatMap(([from, { may, types = [], packages = [] }]) => {
    const mine = all.get(from);
    return [
      ...may
        .filter((to) => mine?.get(to) !== 'run')
        .map(
          (to) => `${from} ${mine?.has(to) ? `takes only types from ${to}: list it in types` : `never imports ${to}`}`,
        ),
      ...types.filter((to) => !mine?.has(to)).map((to) => `${from} never imports types of ${to}`),
      ...packages.filter((p) => !mine?.has(p)).map((p) => `${from} never imports the package ${p}`),
    ];
  });
  expect(idle).toEqual([]);
});

test('the map has no circles, types included', () => {
  const done = new Set<string>();
  const circles: string[] = [];
  const walk = (folder: string, path: string[]) => {
    if (path.includes(folder)) circles.push([...path.slice(path.indexOf(folder)), folder].join(' → '));
    if (path.includes(folder) || done.has(folder)) return;
    for (const to of [...LAYERS[folder].may, ...(LAYERS[folder].types ?? [])]) walk(to, [...path, folder]);
    done.add(folder);
  };
  for (const folder of Object.keys(LAYERS)) walk(folder, []);
  expect(circles).toEqual([]);
});

// A folder past these does several jobs: split it by what it is about, as engine/budget was, rather than raise them.
const MOST_FILES = 30;
const MOST_NAMES = 80;
/** Doors already wider, with how many names each lets out: that may only go down. */
const WIDER: Record<string, number> = { 'engine/edit': 162 };
test('no engine folder holds too many files, or lets too many names out of its door', () => {
  const engine = Object.keys(LAYERS).filter((f) => f.startsWith('engine/'));
  const crowded = engine
    .map((f) => [f, files(join(SRC, f)).filter((p) => !p.endsWith('/index.ts')).length] as const)
    .filter(([, n]) => n > MOST_FILES);
  expect(crowded).toEqual([]);
  const doors = Object.keys(LAYERS)
    .filter((f) => LAYERS[f].door)
    .map((f) => {
      const names = ts
        .createSourceFile(f, readFileSync(join(SRC, f, 'index.ts'), 'utf8'), ts.ScriptTarget.Latest)
        .statements.flatMap((s) => {
          if (!ts.isExportDeclaration(s)) return [];
          // `export *` hides how much it lets out.
          return s.exportClause && ts.isNamedExports(s.exportClause)
            ? s.exportClause.elements.map((e) => e.name.text)
            : Array<string>(MOST_NAMES + 1).fill('*');
        });
      return [f, names.length] as const;
    })
    .filter(([f, n]) => n > MOST_NAMES || f in WIDER);
  expect(Object.fromEntries(doors)).toEqual(WIDER);
});

// A budget worked out twice from the same records must come out the same, on every device and in every test: the time and
// anything random are handed in (Env.clock, Env.newId).
const FIXED = ['engine/core/', 'engine/sync/', 'engine/budget/'];
/** Where a source reads the clock or rolls a die itself, by line. */
function unfixed(source: string): number[] {
  const parsed = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    const now = ts.isNewExpression(node) && node.expression.getText() === 'Date' && !node.arguments?.length;
    if (
      now ||
      (ts.isPropertyAccessExpression(node) &&
        ['Date.now', 'Math.random', 'performance.now', 'crypto.randomUUID', 'crypto.getRandomValues'].includes(
          node.getText(),
        ))
    )
      lines.push(parsed.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return lines;
}
test('the core, the sync and the budget are handed the time and every random id', () => {
  expect(
    unfixed(
      'const a = Date.now();\nconst b = new Date(a);\nconst c = new Date();\nconst d = (r = Math.random) => r();',
    ),
  ).toEqual([1, 3, 4]);
  const found = files(SRC)
    .map((f) => relative(SRC, f))
    .filter((f) => FIXED.some((d) => f.startsWith(d)))
    .flatMap((f) => unfixed(readFileSync(join(SRC, f), 'utf8')).map((line) => `${f}:${line}`));
  expect(found).toEqual([]);
});

// If the checker goes blind, the map above stops meaning anything. These must always be caught.
test.each([
  [
    'a deep relative path into a sibling tab',
    'ui/tabs/accounts/parts/row.tsx',
    "import { x } from '../../activity/activity-view';",
  ],
  ['a dynamic import of an adapter', 'ui/shell/app.tsx', "const m = await import('../../adapters/browser');"],
  [
    'a re-export from an adapter',
    'engine/budget/session/index.ts',
    "export { createEnv } from '../../../adapters/browser';",
  ],
  ['a change reading a report', 'engine/budget/changes/record.ts', "import { buildReport } from '../reports';"],
  [
    'a report reaching the open budget, for a type',
    'engine/budget/reports/reports.ts',
    "import type { OpenBudget } from '../session';",
  ],
  [
    'a screen running the session',
    'ui/tabs/budget/budget-tab.tsx',
    "import { createBudgets } from '../../../engine/budget/session';",
  ],
  [
    'a mixed import from a folder allowed for its types',
    'ui/tabs/budget/budget-tab.tsx',
    "import { type OpenBudget, createBudgets } from '../../../engine/budget/session';",
  ],
  [
    'a screen going round a door',
    'desktop/reports/SpendingReport.tsx',
    "import { figures } from '../../engine/budget/reports/spending';",
  ],
  [
    'a part of the budget going round another’s door',
    'engine/budget/view/view.ts',
    "import { fold } from '../changes/log';",
  ],
  [
    'a desktop story going round a door',
    'desktop/stories/host.tsx',
    "import { figures } from '../../engine/budget/reports/spending';",
  ],
  ['a type reached with typeof import()', 'ui/kit/sheet.tsx', "let b: typeof import('../../engine/budget/session');"],
  ['a side-effect import of a screen', 'engine/core/money.ts', "import '../../ui/kit/ios';"],
  ['react in the engine', 'engine/sync/folder.ts', "import { createElement } from 'react';"],
  ['node in the browser', 'adapters/browser/index.ts', "import { readFileSync } from 'node:fs';"],
  [
    'a runtime import where only types are allowed',
    'engine/words/money.ts',
    "import { currencyOf } from '../budget/model';",
  ],
  [
    'a type import from a folder not allowed at all',
    'ui/kit/sheet.tsx',
    "import type { Budget } from '../../engine/budget/model';",
  ],
  ['a file in a folder the map does not name', 'reports/totals.ts', "import { x } from './y';"],
  ['a folder reaching a root file', 'ui/kit/sheet.tsx', "import { x } from '../../main';"],
  ['a screen importing a story', 'ui/shell/app.tsx', "import { Default } from './toast.stories';"],
  [
    'a screen importing the fixtures',
    'ui/tabs/budget/budget-tab.tsx',
    "import { demoBudgets } from '../../fixtures/demo';",
  ],
  ['the root importing the fixtures', 'main.tsx', "import { demoBudgets } from './ui/fixtures/demo';"],
  [
    'a story reaching the real browser adapter',
    'ui/kit/keys.stories.tsx',
    "import { createEnv } from '../../adapters/browser';",
  ],
  ['a story reaching Dropbox', 'ui/fixtures/demo.ts', "import { x } from '../../adapters/dropbox';"],
  ['a story importing an unlisted package', 'ui/kit/keys.stories.tsx', "import x from 'lodash';"],
  ['the desktop reaching a phone screen', 'desktop/app/App.tsx', "import { Main } from '../../ui/shell/screen';"],
  [
    'a desktop page reaching the browser adapter',
    'desktop/budget/BudgetPage.tsx',
    "import { createEnv } from '../../adapters/browser';",
  ],
  [
    'the register reaching the schedules page',
    'desktop/accounts/ScheduledRows.tsx',
    "import { ScheduleEditor } from '../schedules/ScheduleEditor';",
  ],
  ['a desktop page importing a desktop story', 'desktop/app/App.tsx', "import { desktopAt } from '../stories/host';"],
  [
    'a desktop story reaching the real browser adapter',
    'desktop/stories/host.tsx',
    "import { createEnv } from '../../adapters/browser';",
  ],
  ['a desktop story importing an unlisted package', 'desktop/stories/host.tsx', "import x from 'lodash';"],
  ['the desktop model importing react', 'desktop/model/actions.ts', "import { useState } from 'react';"],
  ['preact in the phone', 'ui/kit/sheet.tsx', "import { useState } from 'preact/hooks';"],
  ['preact in a story', 'ui/kit/keys.stories.tsx', "import { h } from 'preact';"],
  ['node in the agent commands', 'engine/agent/import.ts', "import { readFileSync } from 'node:fs';"],
  [
    'the agent commands reaching an adapter',
    'engine/agent/index.ts',
    "import { createNodeEnv } from '../../adapters/node';",
  ],
  [
    'the command line reaching the editing rules past the agent commands',
    'cli/main.ts',
    "import { parseAmount } from '../engine/edit';",
  ],
  ['the command line reaching a screen', 'cli/main.ts', "import { Sheet } from '../ui/kit';"],
  ['a screen reaching the command line', 'ui/shell/app.tsx', "import { run } from '../../cli/main';"],
])('the checker catches %s', (_, file, source) => {
  const imports = importsOf(source);
  expect(imports).toHaveLength(1);
  expect(breach(file, imports[0])).not.toBeNull();
});

test('the checker allows what the map allows', () => {
  const ok = (file: string, source: string) => importsOf(source).map((i) => breach(file, i));
  expect(ok('engine/words/money.ts', "import type { Currency } from '../budget/model';")).toEqual([null]);
  expect(
    ok('ui/tabs/budget/budget-tab.tsx', "import { type OpenBudget } from '../../../engine/budget/session';"),
  ).toEqual([null]);
  expect(ok('ui/tabs/accounts/parts/row.tsx', "import { Sheet } from '../../../kit';")).toEqual([null]);
  expect(ok('ui/kit/sheet.tsx', "import { useState } from 'react';")).toEqual([null]);
  expect(ok('ui/kit/bar-menu.tsx', "import { createPortal } from 'react-dom';")).toEqual([null]);
  expect(ok('main.tsx', "import { createEnv } from './adapters/browser';")).toEqual([null]);
  expect(ok('ui/fixtures/demo.ts', "import { createDemoEnv } from '../../adapters/browser/demo';")).toEqual([null]);
  expect(ok('ui/fixtures/demo.ts', "import { createBudgets } from '../../engine/budget/session';")).toEqual([null]);
  expect(ok('ui/shell/toast.stories.tsx', "import { demoBudgets } from '../fixtures/demo';")).toEqual([null]);
  expect(ok('ui/shell/toast.stories.tsx', "import { Toast } from './toast';")).toEqual([null]);
  expect(ok('ui/shell/toast.stories.tsx', "import { expect } from 'storybook/test';")).toEqual([null]);
  expect(ok('ui/shell/toast.stories.tsx', "import type { Meta } from '@storybook/react-vite';")).toEqual([null]);
  expect(ok('engine/agent/import.ts', "import { parseAmount } from '../edit';")).toEqual([null]);
  expect(ok('cli/main.ts', "import { importRows } from '../engine/agent';")).toEqual([null]);
  expect(ok('cli/main.ts', "import { createNodeEnv } from '../adapters/node';")).toEqual([null]);
  expect(ok('cli/main.ts', "import { readFileSync } from 'node:fs';")).toEqual([null]);
});

test('only the session and the sync hand out the phone record writer', () => {
  const WRITERS = ['engine/budget/session/session.ts'];
  const broken = files(SRC)
    .map((f) => relative(SRC, f))
    .filter((f) => !WRITERS.includes(f) && /storage\.write\b/.test(readFileSync(join(SRC, f), 'utf8')));
  expect(broken).toEqual([]);
});

// The build ships whatever src reaches, and the offline worker keeps all of it on every phone (F12).
test('src reaches nothing in test/', () => {
  const broken: string[] = [];
  for (const file of files(SRC)) {
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(
      /(?:from |import\(|import\.meta\.glob(?:<[^>]*>)?\()\s*'([^']+)'/g,
    )) {
      if (spec.startsWith('.') && relative(SRC, join(file, '..', spec)).startsWith('../test/'))
        broken.push(`${relative(SRC, file)}: ${spec}`);
    }
  }
  expect(broken).toEqual([]);
});

// What the build actually ships (no story, no fixture) is checked on the suite's one production build, in
// test/tooling/one-build.test.ts.

// One framework (React) for both views: Preact is gone, and nothing may bring it back, in the app, its tests or Storybook.
test('nothing imports preact', () => {
  const ROOT_DIR = join(__dirname, '..');
  const sources = [SRC, join(ROOT_DIR, 'test'), join(ROOT_DIR, '.storybook')].flatMap((d) =>
    files(d, /\.(tsx?|mts|mjs|js)$/),
  );
  const found = sources.filter((f) =>
    importsOf(readFileSync(f, 'utf8')).some(
      ({ spec }) =>
        spec === 'preact' ||
        spec.startsWith('preact/') ||
        spec.startsWith('@preact/') ||
        spec.startsWith('@storybook/preact'),
    ),
  );
  expect(found.map((f) => relative(ROOT_DIR, f))).toEqual([]);
});
