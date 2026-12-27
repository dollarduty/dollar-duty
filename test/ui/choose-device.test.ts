// @vitest-environment happy-dom
// A wiped browser asks which of this app's devices it is (src/ui/tabs/budget/choose-device.tsx).
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import type { Adoptable } from '../../src/engine/budget/session';
import { ChooseDevice } from '../../src/ui/tabs/budget/choose-device';

const devices: Adoptable[] = [{ deviceGUID: 'G-B', letter: 'B', name: 'iPhone', knowledge: 'A-3,B-7' }];

async function shown(adoptDevice = vi.fn(async () => {}), registerNewDevice = vi.fn(async () => {})) {
  const root = document.createElement('div');
  await act(async () =>
    render(createElement(ChooseDevice, { devices, budget: { adoptDevice, registerNewDevice } }), root),
  );
  return { root, adoptDevice, registerNewDevice, buttons: [...root.querySelectorAll('button')] };
}

it('lists the devices and takes the one tapped back', async () => {
  const { root, adoptDevice, buttons } = await shown();
  expect(root.textContent).toContain('Is this phone one of these?');
  expect(buttons[0].textContent).toContain('B · iPhone');
  await act(async () => buttons[0].click());
  expect(adoptDevice).toHaveBeenCalledWith('G-B');
});

it('registers as new from the last button', async () => {
  const { registerNewDevice, buttons } = await shown();
  expect(buttons.at(-1)?.textContent).toBe('No, register as new');
  await act(async () => buttons.at(-1)?.click());
  expect(registerNewDevice).toHaveBeenCalledOnce();
});

it('says why when taking the device back failed', async () => {
  const { root, buttons } = await shown(vi.fn(async () => Promise.reject(new Error('Offline.'))));
  await act(async () => buttons[0].click());
  await vi.waitFor(() => expect(root.textContent).toContain('Offline.'));
});
