// src/engine/edit is the only place either view reads typed money or builds a Change that carries an
// amount. A view that calls currency.parse, or writes one of these Changes by hand, can drift from the other view again.
// Stories and fixtures read figures back off the screen to check them, and are left alone.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';

const SRC = join(__dirname, '../../src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

const VIEWS = [...files(join(SRC, 'ui')), ...files(join(SRC, 'desktop'))].filter((f) => {
  const rel = relative(SRC, f);
  return !rel.startsWith('ui/fixtures/') && !/\.stories\.tsx?$/.test(rel);
});

/** The Changes that carry a typed amount or name, as an object literal's first key with a value. */
const KEYS = [
  'add',
  'budget',
  'move',
  'quickBudget',
  'overspending',
  'addAccount',
  'reconcile',
  'adjustBalance',
  'renamePayee',
  'addSchedule',
  'editSchedule',
];
const LITERAL = new RegExp(`\\{\\s*(${KEYS.join('|')}):\\s+(?![A-Z]\\w*[<;,}])`);
/** An edit that sets an amount or a split's lines. */
const EDIT_AMOUNT = /\{\s*edit:[^}]*set:\s*\{[^}]*\b(amount|lines)\b/;
const PARSE = /\.parse\((?!\s*\()/;

function breaches(source: string) {
  return source.split('\n').flatMap((line, i) => {
    const code = line.replace(/\/\/.*$/, '').replace(/JSON\.parse\(|Date\.parse\(/g, '');
    return LITERAL.test(code) || EDIT_AMOUNT.test(code) || PARSE.test(code) ? [`${i + 1}: ${line.trim()}`] : [];
  });
}

test('the views read typed money and build these Changes only through src/engine/edit', () => {
  const found = VIEWS.flatMap((f) => breaches(readFileSync(f, 'utf8')).map((b) => `${relative(SRC, f)}:${b}`));
  expect(found).toEqual([]);
});

test('the guard sees what it guards against', () => {
  expect(breaches('const n = currency.parse(text);')).toHaveLength(1);
  expect(breaches('change({ budget: 5, month, categoryId });')).toHaveLength(1);
  expect(breaches('onMove({ move: amountOf(leg), month, from, to });')).toHaveLength(1);
  expect(breaches('keep({ edit: t.id, set: { amount: -5 } });')).toHaveLength(1);
  expect(breaches("export function LoadError({ budget }: { budget: Pick<OpenBudget, 'backups'> }) {")).toHaveLength(0);
  expect(breaches('const x = JSON.parse(text);')).toHaveLength(0);
});
