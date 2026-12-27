// @vitest-environment happy-dom
// Amounts in the budget finer than its currency's smallest unit (src/engine/core/math.ts). Desktop rounds each figure as it
// works one out, so with such amounts a total on the phone can differ from desktop's by a paisa. The phone can't
// promise the same number then, so Settings says so instead of showing a total that might quietly differ.
import '../support/dom';
import { afterEach, expect, it } from 'vitest';
import { openSettings } from '../support/settings';

let settings: Awaited<ReturnType<typeof openSettings>>;
afterEach(() => settings.close());

const alerts = (el: HTMLElement) => [...el.querySelectorAll('[role="alert"]')].map((a) => a.textContent ?? '');

it('says nothing when every amount is whole', async () => {
  settings = await openSettings({ irregular: [] });
  expect(alerts(settings.page()).filter((t) => /amount/.test(t))).toEqual([]);
});

it('says how many amounts are finer than the currency allows, and what that means for the numbers', async () => {
  settings = await openSettings({ irregular: ['transaction T1: 10.005', 'MCB/2026-10/A1: 3.3333'] });
  const [said] = alerts(settings.page()).filter((t) => /amount/.test(t));
  expect(said).toContain('2 amounts in this budget');
  expect(said).toMatch(/may differ from YNAB4/);
});
