// @vitest-environment happy-dom
// A field the phone saves from is saved once, when it is left, never per keystroke. Under Preact, onChange was the
// browser's change event (on leaving the field); under React it fires on every keystroke. So no text field in the
// phone's screens may listen with onChange (checkboxes, radios, selects and file pickers change once per choice and
// may), and typing a category's new name saves nothing until the field is left, then saves it once.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../support/dom';
import { category, monthOf, mountPlan } from '../support/plan';
import { clearPhone } from '../support/provider';
import { act } from '../support/render';

const UI = join(__dirname, '../../src/ui');
/** The input types whose change event is one choice, not typing. */
const CHOICE = new Set(['checkbox', 'radio', 'file', 'color', 'range']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : name.endsWith('.tsx') ? [path] : [];
  });
}

/** The lines of `source` with an `<input>` that takes typing, or a `<textarea>`, that has an onChange. */
function typedFieldsWithOnChange(source: string): number[] {
  const sf = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: number[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
      const attr = (name: string) => attrs.find((a) => a.name.getText(sf) === name);
      const type = attr('type')?.initializer;
      const typeText = type && ts.isStringLiteral(type) ? type.text : type ? '(computed)' : 'text';
      const typed = tag === 'textarea' || (tag === 'input' && !CHOICE.has(typeText));
      if (typed && attr('onChange')) found.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

it('no text field in the phone listens with onChange, which React fires per keystroke', () => {
  const found = files(UI).flatMap((f) =>
    typedFieldsWithOnChange(readFileSync(f, 'utf8')).map((line) => `${relative(UI, f)}:${line}`),
  );
  expect(found).toEqual([]);
});

it('the check finds a text, money or search field with onChange, and passes a checkbox or a select', () => {
  expect(typedFieldsWithOnChange('<input value={v} onChange={(e) => save(e.currentTarget.value)} />')).toEqual([1]);
  expect(typedFieldsWithOnChange('<input type="number" inputMode="decimal" onChange={save} />')).toEqual([1]);
  expect(typedFieldsWithOnChange('<input type="search" onChange={save} />')).toEqual([1]);
  expect(typedFieldsWithOnChange('<textarea onChange={save}></textarea>')).toEqual([1]);
  expect(typedFieldsWithOnChange('<input type="checkbox" onChange={save} />')).toEqual([]);
  expect(typedFieldsWithOnChange('<select onChange={save}><option /></select>')).toEqual([]);
  expect(typedFieldsWithOnChange('<input value={v} onInput={save} onBlur={commit} />')).toEqual([]);
});

let open: ReturnType<typeof mountPlan>[] = [];
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  clearPhone();
  vi.useRealTimers();
});

/** One keystroke as the browser makes it: the value changes under React (not through its setter), then input fires. */
function keystroke(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

it("typing a category's name saves nothing until the field is left, then saves it once", async () => {
  const plan = mountPlan({
    categories: [category('A1', 'Bills', 'Rent')],
    months: [monthOf('2026-10', { A1: [0, 0, 0] })],
  });
  open.push(plan);
  await act(() => plan.root.querySelector<HTMLElement>('.appbar-leading [aria-label="Edit"]')?.click());
  const input = [...plan.root.querySelectorAll<HTMLInputElement>('.el-name')].find((n) => n.value === 'Rent');
  if (!input) throw new Error('no Rent field');
  await act(() => input.focus());
  for (const typed of ['M', 'Mo', 'Mor', 'Mort', 'Mortgage']) {
    await act(() => keystroke(input, typed));
    // A change event too, as a browser sends on some fields: still nothing is saved while the field has focus.
    await act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(plan.changes).toEqual([]);
  }
  expect(input.value).toBe('Mortgage');
  await act(() => input.blur());
  expect(plan.changes).toEqual([{ editCategory: 'A1', set: { name: 'Mortgage' } }]);
});
