// Holds src to its layer map (test/support/layer-map.ts). Biome bans import cycles and what the engine may not touch (biome.json).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import ts from 'typescript';
import { expect, test } from 'vitest';
import { ASSETS, DESKTOP_STORIES, type Import, importsOf, LAYERS, owner, ROOT, STORIES } from './support/layer-map';

const SRC = join(__dirname, '../src');
const ENGINE = ['react', 'react-dom']; // never imported: the engine runs with no screen
// The palette and its colour maths too (plain data, no platform).
const STORY_MAY = (to: string) =>
  to.startsWith('engine/') || to.startsWith('ui/') || to === 'feedback' || to === 'theme';
// fast-check makes the generated budgets the stories draw (ui/fixtures/generated.ts).
const STORY_PACKAGES = ['react', 'react-dom', 'storybook', '@storybook', 'fast-check'];
const STORY_DEMO = 'adapters/browser/demo';
const DESKTOP_STORY_PACKAGES = ['react', 'react-dom', 'react-aria-components', 'storybook', '@storybook'];

function files(dir: string, only = /\.tsx?$/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, only) : only.test(name) ? [path] : [];
  });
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
const WIDER: Record<string, number> = { 'engine/edit': 124 };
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

// Biome refuses the platform's names in the engine (biome.json, deniedGlobals), but only bare: the same thing asked of the
// global object is the same reach, so the one list is read here too.
type BiomeRules = {
  overrides: { linter?: { rules?: { style?: { noRestrictedGlobals?: { options: { deniedGlobals: object } } } } } }[];
};
const DENIED = (JSON.parse(readFileSync(join(__dirname, '../biome.json'), 'utf8')) as BiomeRules).overrides.flatMap(
  (o) => Object.keys(o.linter?.rules?.style?.noRestrictedGlobals?.options.deniedGlobals ?? {}),
);
const GLOBAL_OBJECTS = ['globalThis', 'self', 'global'];
/**
 * Where a source reaches a denied name through the global object, by line. `globalThis` may only be asked for a name in
 * the open: handed on, renamed or taken apart, or asked for a name worked out, it could give anything.
 */
function platformReached(source: string): number[] {
  const parsed = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && GLOBAL_OBJECTS.includes(node.text)) {
      const { parent } = node;
      const asked =
        ts.isPropertyAccessExpression(parent) && parent.expression === node
          ? parent.name.text
          : ts.isElementAccessExpression(parent) &&
              parent.expression === node &&
              ts.isStringLiteralLike(parent.argumentExpression)
            ? parent.argumentExpression.text
            : null;
      if (asked === null ? node.text === 'globalThis' : [...DENIED, ...GLOBAL_OBJECTS].includes(asked))
        lines.push(parsed.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return [...new Set(lines)];
}
test('the engine reaches no platform through the global object', () => {
  expect(DENIED).toEqual(expect.arrayContaining(['fetch', 'localStorage', 'window', 'process']));
  const found = files(join(SRC, 'engine')).flatMap((f) =>
    platformReached(readFileSync(f, 'utf8')).map((line) => `${relative(SRC, f)}:${line}`),
  );
  expect(found).toEqual([]);
});
test.each([
  ['a name asked of it', 'const get = (url) => globalThis.fetch(url);'],
  ['a name asked of it carefully', 'const kept = globalThis?.localStorage ?? null;'],
  ['a name in brackets', "globalThis['fetch'](url);"],
  ['a name worked out', 'globalThis[name];'],
  ['a name taken out of it', 'const { fetch } = globalThis;'],
  ['the global object renamed', 'const g = globalThis;'],
  ['the global object under another type', '(globalThis as unknown as { fetch: F }).fetch(url);'],
  ['the global object asked for itself', 'globalThis.globalThis.fetch(url);'],
  ['its other names', 'self.fetch(url);'],
])('the platform check catches %s', (_, source) => {
  expect(platformReached(source)).toEqual([1]);
});
test('the platform check allows what every host has, and what the host hands over', () => {
  expect(platformReached('const id = globalThis.crypto?.randomUUID?.();')).toEqual([]);
  expect(platformReached('const res = await host.fetch(url);\nhost.store.getItem(key);')).toEqual([]);
  expect(platformReached("// globalThis.fetch\nconst words = 'globalThis.fetch';")).toEqual([]);
  expect(platformReached('const self = accounts[0];\nself.balance;')).toEqual([]);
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
