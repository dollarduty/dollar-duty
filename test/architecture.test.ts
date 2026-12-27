// The shape of src lives here, in one map, and nowhere else. Biome only bans import cycles.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { expect, test } from 'vitest';

const SRC = join(__dirname, '../src');

// The three layers of src: engine (the budget, true anywhere), adapters (where bytes live), ui (what the thumb
// touches). The engine sees neither of the others; the screens never reach a platform except through main.tsx.
// Each folder lists the only other folders it may import; its own files are always allowed. A folder named in
// `types` may be imported only with `import type`. Changing this map is a design decision: edit it on purpose.
type Rule = { may: string[]; types?: string[]; packages?: string[] };
const ENGINE = ['react', 'react-dom']; // never imported: the engine runs with no screen
const LAYERS: Record<string, Rule> = {
  'engine/core': { may: [] },
  'engine/kv': { may: [] },
  'engine/sync': { may: [] },
  'engine/prefs': { may: ['engine/kv'] },
  'engine/budget': { may: ['engine/core', 'engine/sync', 'engine/kv'] },
  // Budgets made from another app's (new YNAB, Actual). Builds the budget's own records and hands them to it (Budgets.importBudget);
  // the budget knows no other app, so a new source is one more file here.
  'engine/import': { may: ['engine/core', 'engine/sync', 'engine/budget'] },
  'engine/words': { may: [], types: ['engine/budget', 'engine/import'] },
  // One set of editing rules for both views: typed amounts, splits, and the Change each act makes.
  'engine/edit': { may: ['engine/budget', 'engine/core'] },
  // What an AI agent (or a person) can ask of a budget, as plain commands with JSON in and out: read, add, reconcile,
  // budget, undo. One set for every way in (the command line now, a local MCP server later), and the same editing rules
  // the screens use, so an agent's writes are a device's writes like any other. No platform: the host hands it the budget.
  'engine/agent': { may: ['engine/budget', 'engine/import', 'engine/edit', 'engine/core', 'engine/words'] },

  'adapters/dropbox': { may: ['engine/sync', 'engine/kv'] },
  'adapters/local': { may: ['engine/sync'], packages: ['node:'] },
  'adapters/browser': { may: ['engine/sync', 'engine/budget', 'engine/prefs', 'engine/kv', 'adapters/dropbox'] },
  'adapters/node': { may: ['engine/sync', 'engine/budget', 'engine/words', 'engine/kv', 'adapters/dropbox', 'adapters/local'], packages: ['node:'] },

  // The `dd` command line (npm run cli): the composition root of the second host. It reads the arguments, makes the
  // budget from this Mac's Env (adapters/node: Dropbox or a local folder), runs an engine/agent command and prints it.
  // It holds no budget rules of its own: those live in engine/agent, where a future MCP server reaches them too.
  cli: { may: ['engine/agent', 'engine/budget', 'engine/words', 'adapters/node'], packages: ['node:'] },

  feedback: { may: [] },
  // The palette and the rules that make every colour from it (npm run theme). Plain data and maths: the screens read
  // the few colours a script needs (the status bar, the flags) from here, and the stylesheets get the rest generated.
  theme: { may: [] },

  // What both views share for moving between them: the offer of the other view, and the edits it waits for.
  views: { may: ['engine/prefs'], packages: ['react'] },

  'ui/kit': { may: ['theme'], packages: ['react', 'react-dom'] },
  'ui/context': { may: ['engine/budget', 'engine/prefs'], packages: ['react', 'react-dom'] },
  'ui/sheets/pickers': { may: ['engine/budget', 'engine/import', 'engine/edit', 'engine/prefs', 'engine/words', 'ui/kit', 'ui/context', 'views'], packages: ['react', 'react-dom'] },
  'ui/sheets/entry': { may: ['engine/budget', 'engine/edit', 'engine/words', 'ui/kit', 'ui/sheets/pickers', 'ui/context'], packages: ['react', 'react-dom'] },
  'ui/sheets/settings': {
    may: ['engine/budget', 'engine/edit', 'engine/prefs', 'engine/words', 'feedback', 'ui/kit', 'ui/sheets/pickers', 'ui/context', 'ui/landing', 'views'],
    packages: ['react', 'react-dom'],
  },
  'ui/tabs/budget': { may: ['engine/budget', 'engine/edit', 'engine/words', 'ui/kit', 'ui/sheets/entry', 'ui/sheets/pickers', 'ui/context'], packages: ['react', 'react-dom'] },
  'ui/tabs/activity': { may: ['engine/budget', 'engine/edit', 'ui/kit', 'ui/sheets/entry', 'ui/context'], packages: ['react', 'react-dom'] },
  'ui/tabs/reports': { may: ['engine/budget', 'engine/words', 'ui/kit', 'ui/sheets/entry', 'ui/sheets/pickers', 'ui/context'], packages: ['react', 'react-dom'] },
  'ui/tabs/accounts': { may: ['engine/budget', 'engine/edit', 'engine/words', 'ui/kit', 'ui/sheets/entry', 'ui/context'], packages: ['react', 'react-dom'] },
  // The landing page (the signed-out first screen): only the pictures npm run landing makes and the brand's mark.
  'ui/landing': { may: [], packages: ['react', 'react-dom'] },
  'ui/shell': {
    may: ['engine/budget', 'engine/prefs', 'engine/words', 'theme', 'ui/kit', 'ui/tabs/budget', 'ui/tabs/activity', 'ui/tabs/accounts', 'ui/tabs/reports', 'ui/sheets/settings', 'ui/sheets/entry', 'ui/sheets/pickers', 'ui/context', 'ui/landing', 'views'],
    packages: ['react', 'react-dom'],
  },

  // The desktop UI (/desktop/): React 19 over the same engine, never through the phone's screens. Its own components
  // (desktop/kit) know nothing of the budget but how money is typed; desktop/model is plain functions (tested without a
  // screen); desktop/data is the one place a screen meets the open budget. Listed before 'desktop', which is the entry.
  'desktop/model': { may: ['engine/budget', 'engine/edit', 'engine/prefs', 'engine/words'] },
  'desktop/data': { may: ['engine/budget', 'engine/prefs', 'desktop/model'], packages: ['react'] },
  // The desktop's own components: react-aria underneath, typed money read by engine/edit.
  'desktop/kit': { may: ['engine/budget', 'engine/edit', 'desktop/model'], packages: ['react', 'react-dom', 'react-aria-components'] },
  'desktop/ui': { may: ['desktop/kit', 'engine/budget', 'desktop/data', 'desktop/model'], packages: ['react', 'react-dom', 'react-aria-components', '@emotion/css'] },
  'desktop/budget': { may: ['desktop/kit', 'engine/budget', 'engine/edit', 'desktop/data', 'desktop/model', 'desktop/ui'], packages: ['react', '@emotion/css'] },
  // The app hands the register the schedule editor its scheduled rows open: desktop/schedules reuses the register's cells.
  'desktop/accounts': { may: ['desktop/kit', 'engine/budget', 'engine/edit', 'engine/words', 'desktop/data', 'desktop/model', 'desktop/ui', 'views'], packages: ['react', '@emotion/css'] },
  'desktop/schedules': { may: ['desktop/kit', 'engine/budget', 'engine/edit', 'desktop/data', 'desktop/model', 'desktop/ui', 'desktop/accounts'], packages: ['react', '@emotion/css'] },
  'desktop/payees': { may: ['desktop/kit', 'engine/budget', 'engine/edit', 'desktop/data', 'desktop/model', 'desktop/ui', 'desktop/accounts'], packages: ['react', '@emotion/css'] },
  'desktop/reports': { may: ['desktop/kit', 'engine/budget', 'engine/words', 'desktop/data', 'desktop/model', 'desktop/ui', 'desktop/accounts', 'views'], packages: ['react', 'recharts', '@emotion/css'] },
  'desktop/app': {
    may: ['feedback', 'desktop/kit', 'engine/budget', 'engine/import', 'engine/edit', 'engine/prefs', 'engine/words', 'desktop/data', 'desktop/model', 'desktop/ui', 'desktop/budget', 'desktop/accounts', 'desktop/schedules', 'desktop/payees', 'desktop/reports', 'views'],
    packages: ['react', '@emotion/css'],
  },
  // The desktop's composition root, as main.tsx is the phone's: the one desktop file that reaches the browser adapter.
  desktop: { may: ['adapters/browser', 'engine/budget', 'engine/prefs', 'desktop/app', 'desktop/data', 'desktop/model'], packages: ['react', 'react-dom'] },
};
// The stories (any *.stories.tsx, and the budgets and providers they share in ui/fixtures) are the UI's test harness.
// They may draw anything in ui and read the engine, and reach a platform only through the demo budget. Nothing else
// imports them, so main.tsx never reaches one and the build never ships one (the build test below checks the output).
const STORIES = 'stories';
// The palette and its colour maths too (plain data, no platform).
const STORY_MAY = (to: string) => to.startsWith('engine/') || to.startsWith('ui/') || to === 'feedback' || to === 'theme';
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
/** Every module a source names: static imports and re-exports, side-effect imports and import(). */
function importsOf(source: string): Import[] {
  const found: Import[] = [];
  for (const [statement, kind, , spec] of source.matchAll(/^\s*(import|export)\b([\w\s{},*$]*?)\bfrom\s*'([^']+)'/gms)) {
    found.push({ spec, typeOnly: new RegExp(`^\\s*${kind}\\s+type\\b`).test(statement) });
  }
  for (const [, spec] of source.matchAll(/^\s*import\s*'([^']+)'/gm)) found.push({ spec, typeOnly: false });
  for (const [, spec] of source.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g)) found.push({ spec, typeOnly: false });
  return found;
}

/** Why `file` (relative to src) may not import `spec`, or null when it may. */
function breach(file: string, { spec, typeOnly }: Import): string | null {
  const from = owner(file);
  if (from === null) return `${file} is in a folder the layer map does not name`;
  if (from === DESKTOP_STORIES) {
    if (!spec.startsWith('.')) return DESKTOP_STORY_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`)) ? null : `${file}: a desktop story may not import the package ${spec}`;
    const to = owner(relative(SRC, join(SRC, dirname(file), spec)));
    const target = relative(SRC, join(SRC, dirname(file), spec)).replace(/\.tsx?$/, '');
    if (ASSETS.test(target) || to === DESKTOP_STORIES || to === STORIES || to === 'theme' || to?.startsWith('engine/') || (to?.startsWith('desktop') && to !== 'desktop') || target === STORY_DEMO) return null;
    return `${file}: a desktop story may import the desktop, the story fixtures, the engine and the palette, not ${spec}`;
  }
  if (!spec.startsWith('.')) {
    if (from === ROOT) return null;
    if (from === STORIES) return STORY_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`)) ? null : `${file}: a story may not import the package ${spec}`;
    const allowed = LAYERS[from].packages ?? [];
    if (from.startsWith('engine/') && ENGINE.some((p) => spec === p || spec.startsWith(`${p}/`))) return `${file}: the engine imports no ${spec}`;
    return allowed.some((p) => spec === p || spec.startsWith(p.endsWith(':') ? p : `${p}/`)) ? null : `${file}: ${from} may not import the package ${spec}`;
  }
  const target = relative(SRC, join(SRC, dirname(file), spec));
  if (target.startsWith('..')) return `${file}: ${spec} reaches outside src`;
  if (ASSETS.test(target)) return null;
  const to = owner(target);
  if (to === null) return `${file}: ${spec} is in a folder the layer map does not name`;
  if ((to === STORIES || to === DESKTOP_STORIES) && from !== STORIES) return `${file}: only stories import stories and fixtures (${spec})`;
  if (from === STORIES) {
    if (to === STORIES || STORY_MAY(to) || target.replace(/\.tsx?$/, '') === STORY_DEMO) return null;
    return `${file}: a story may import ui, the engine and ${STORY_DEMO}, not ${spec}`;
  }
  if (from === ROOT || to === from) return null;
  if (to === ROOT) return `${file}: only the root imports root files (${spec})`;
  if (LAYERS[from].may.includes(to)) return null;
  if (LAYERS[from].types?.includes(to)) return typeOnly ? null : `${file}: ${from} may import only types from ${to} (${spec})`;
  return `${file}: ${from} may import only ${[...LAYERS[from].may, ...(LAYERS[from].types ?? []).map((t) => `types of ${t}`)].join(', ') || 'its own files'}, not ${spec}`;
}

test('every folder in src is in the layer map', () => {
  const unmapped = [...new Set(files(SRC).map((f) => relative(SRC, f)).filter((f) => owner(f) === null).map((f) => dirname(f)))];
  expect(unmapped).toEqual([]);
});

test('every import in src follows the layer map', () => {
  const broken = files(SRC).flatMap((f) => {
    const file = relative(SRC, f);
    return importsOf(readFileSync(f, 'utf8')).flatMap((i) => breach(file, i) ?? []);
  });
  expect(broken).toEqual([]);
});

// If the checker goes blind, the map above stops meaning anything. These must always be caught.
test.each([
  ['a deep relative path into a sibling tab', 'ui/tabs/accounts/parts/row.tsx', "import { x } from '../../activity/activity-view';"],
  ['a dynamic import of an adapter', 'ui/shell/app.tsx', "const m = await import('../../adapters/browser');"],
  ['a re-export from an adapter', 'engine/budget/index.ts', "export { createEnv } from '../../adapters/browser';"],
  ['a side-effect import of a screen', 'engine/core/money.ts', "import '../../ui/kit/ios';"],
  ['react in the engine', 'engine/sync/folder.ts', "import { createElement } from 'react';"],
  ['node in the browser', 'adapters/browser/index.ts', "import { readFileSync } from 'node:fs';"],
  ['a runtime import where only types are allowed', 'engine/words/money.ts', "import { formatMoney } from '../budget/money';"],
  ['a type import from a folder not allowed at all', 'ui/kit/sheet.tsx', "import type { Budget } from '../../engine/budget';"],
  ['a file in a folder the map does not name', 'reports/totals.ts', "import { x } from './y';"],
  ['a folder reaching a root file', 'ui/kit/sheet.tsx', "import { x } from '../../main';"],
  ['a screen importing a story', 'ui/shell/app.tsx', "import { Default } from './toast.stories';"],
  ['a screen importing the fixtures', 'ui/tabs/budget/budget-tab.tsx', "import { demoBudgets } from '../../fixtures/demo';"],
  ['the root importing the fixtures', 'main.tsx', "import { demoBudgets } from './ui/fixtures/demo';"],
  ['a story reaching the real browser adapter', 'ui/kit/keys.stories.tsx', "import { createEnv } from '../../adapters/browser';"],
  ['a story reaching Dropbox', 'ui/fixtures/demo.ts', "import { x } from '../../adapters/dropbox';"],
  ['a story importing an unlisted package', 'ui/kit/keys.stories.tsx', "import x from 'lodash';"],
  ['the desktop reaching a phone screen', 'desktop/app/App.tsx', "import { Main } from '../../ui/shell/screen';"],
  ['a desktop page reaching the browser adapter', 'desktop/budget/BudgetPage.tsx', "import { createEnv } from '../../adapters/browser';"],
  ['the register reaching the schedules page', 'desktop/accounts/ScheduledRows.tsx', "import { ScheduleEditor } from '../schedules/ScheduleEditor';"],
  ['a desktop page importing a desktop story', 'desktop/app/App.tsx', "import { desktopAt } from '../stories/host';"],
  ['a desktop story reaching the real browser adapter', 'desktop/stories/host.tsx', "import { createEnv } from '../../adapters/browser';"],
  ['a desktop story importing an unlisted package', 'desktop/stories/host.tsx', "import x from 'lodash';"],
  ['the desktop model importing react', 'desktop/model/actions.ts', "import { useState } from 'react';"],
  ['preact in the phone', 'ui/kit/sheet.tsx', "import { useState } from 'preact/hooks';"],
  ['preact in a story', 'ui/kit/keys.stories.tsx', "import { h } from 'preact';"],
  ['node in the agent commands', 'engine/agent/import.ts', "import { readFileSync } from 'node:fs';"],
  ['the agent commands reaching an adapter', 'engine/agent/index.ts', "import { createNodeEnv } from '../../adapters/node';"],
  ['the command line reaching the editing rules past the agent commands', 'cli/main.ts', "import { parseAmount } from '../engine/edit';"],
  ['the command line reaching a screen', 'cli/main.ts', "import { Sheet } from '../ui/kit';"],
  ['a screen reaching the command line', 'ui/shell/app.tsx', "import { run } from '../../cli/main';"],
])('the checker catches %s', (_, file, source) => {
  const imports = importsOf(source);
  expect(imports).toHaveLength(1);
  expect(breach(file, imports[0])).not.toBeNull();
});

test('the checker allows what the map allows', () => {
  const ok = (file: string, source: string) => importsOf(source).map((i) => breach(file, i));
  expect(ok('engine/words/money.ts', "import type { Money } from '../budget/types';")).toEqual([null]);
  expect(ok('ui/tabs/accounts/parts/row.tsx', "import { Sheet } from '../../../kit';")).toEqual([null]);
  expect(ok('ui/kit/sheet.tsx', "import { useState } from 'react';")).toEqual([null]);
  expect(ok('ui/kit/bar-menu.tsx', "import { createPortal } from 'react-dom';")).toEqual([null]);
  expect(ok('main.tsx', "import { createEnv } from './adapters/browser';")).toEqual([null]);
  expect(ok('ui/fixtures/demo.ts', "import { createDemoEnv } from '../../adapters/browser/demo';")).toEqual([null]);
  expect(ok('ui/fixtures/demo.ts', "import { createBudgets } from '../../engine/budget';")).toEqual([null]);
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
  const WRITERS = ['engine/budget/session.ts', 'engine/budget/syncing.ts'];
  const broken = files(SRC)
    .map((f) => relative(SRC, f))
    .filter((f) => !WRITERS.includes(f) && /storage\.write\b/.test(readFileSync(join(SRC, f), 'utf8')));
  expect(broken).toEqual([]);
});

// The build ships whatever src reaches, and the offline worker keeps all of it on every phone (F12).
test('src reaches nothing in test/', () => {
  const broken: string[] = [];
  for (const file of files(SRC)) {
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(/(?:from |import\(|import\.meta\.glob(?:<[^>]*>)?\()\s*'([^']+)'/g)) {
      if (spec.startsWith('.') && relative(SRC, join(file, '..', spec)).startsWith('../test/')) broken.push(`${relative(SRC, file)}: ${spec}`);
    }
  }
  expect(broken).toEqual([]);
});

// What the build actually ships (no story, no fixture) is checked on the suite's one production build, in
// test/tooling/one-build.test.ts.

// One framework (React) for both views: Preact is gone, and nothing may bring it back, in the app, its tests or Storybook.
test('nothing imports preact', () => {
  const ROOT_DIR = join(__dirname, '..');
  const sources = [SRC, join(ROOT_DIR, 'test'), join(ROOT_DIR, '.storybook')].flatMap((d) => files(d, /\.(tsx?|mts|mjs|js)$/));
  const found = sources.filter((f) => importsOf(readFileSync(f, 'utf8')).some(({ spec }) => spec === 'preact' || spec.startsWith('preact/') || spec.startsWith('@preact/') || spec.startsWith('@storybook/preact')));
  expect(found.map((f) => relative(ROOT_DIR, f))).toEqual([]);
});
