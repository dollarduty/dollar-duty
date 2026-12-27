// @vitest-environment happy-dom
// Keyboard shortcuts: every key in a cap of its own, and a search over the page, the keys and the words, which Escape
// clears before it closes the window.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { keyCaps, shortcuts } from '../../src/desktop/model/menubar';
import { ShortcutsDialog } from '../../src/desktop/app/Shortcuts';

const host = document.body.appendChild(document.createElement('div'));
afterEach(() => act(() => render(null, host)));

it('draws keys pressed together as one cap each, and leaves the words between as words', () => {
  expect(keyCaps('⇧⌘Z')).toEqual([{ caps: ['⇧', '⌘', 'Z'] }]);
  expect(keyCaps('Ctrl+Shift+Z')).toEqual([{ caps: ['Ctrl', 'Shift', 'Z'] }]);
  expect(keyCaps('C or ⇧⌘C')).toEqual([{ caps: ['C'] }, { word: 'or' }, { caps: ['⇧', '⌘', 'C'] }]);
  expect(keyCaps('+ − * /')).toEqual(['+', '−', '*', '/'].map((k) => ({ caps: [k] })));
  expect(keyCaps('⌥-click an arrow')).toEqual([{ caps: ['⌥'] }, { word: 'click' }, { word: 'an' }, { word: 'arrow' }]);
  expect(keyCaps('⇧F10')).toEqual([{ caps: ['⇧', 'F10'] }]);
});

it('loses no key of any shortcut, on a Mac or off it', () => {
  for (const mac of [true, false])
    for (const { keys } of shortcuts(mac)) {
      const drawn = keyCaps(keys).flatMap((p) => ('word' in p ? [p.word] : p.caps));
      const bare = (s: string) =>
        (keys.startsWith('+') || keys.includes(' + ') ? s : s.replace(/\+/g, '')).replace(/[\s-]/g, '');
      expect(bare(drawn.join('')), keys).toBe(bare(keys));
    }
});

it('searches as you type; Escape clears the search, then closes', async () => {
  const onClose = vi.fn();
  await act(() => render(createElement(ShortcutsDialog, { onClose }), host));
  const rows = () => [...document.querySelectorAll('.dd-shortcuts-row')];
  const all = rows().length;
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Search shortcuts"]')!;
  const type = (text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const pressEscape = () =>
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  await type('redo');
  expect(rows().map((r) => r.firstElementChild?.textContent)).toEqual(['Redo']);
  await type('no such key');
  expect(rows()).toEqual([]);
  expect(document.querySelector('[role="status"]')?.textContent).toContain('no such key');
  await pressEscape();
  expect(field.value).toBe('');
  expect(rows()).toHaveLength(all);
  expect(onClose).not.toHaveBeenCalled();
  await pressEscape();
  expect(onClose).toHaveBeenCalled();
});
