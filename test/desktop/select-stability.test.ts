// @vitest-environment happy-dom
import '../support/dom';
import { createElement, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { act, render } from '../support/render';
import { Select } from '../../src/desktop/kit/Select';

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
});

const MONTHS = [
  ['2026-12', 'December 2026'],
  ['2027-01', 'January 2027'],
] as const;

function Picker() {
  const [value, setValue] = useState('');
  const options = value ? MONTHS : ([['', 'Choose a month'], ...MONTHS] as readonly (readonly [string, string])[]);
  return createElement(Select<string>, {
    'aria-label': 'Due month',
    options,
    value,
    onChange: setValue,
  });
}

it('can choose an option when choosing it removes another option above it', async () => {
  host = document.createElement('div');
  document.body.append(host);
  await act(() => render(createElement(Picker), host!));
  const trigger = host!.querySelector<HTMLElement>('button[aria-haspopup="listbox"]');
  expect(trigger).not.toBeNull();
  await act(() => trigger!.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === 'January 2027',
  );
  expect(option).toBeDefined();
  await act(() => option!.click());
  expect(host!.textContent).toContain('January 2027');
});
