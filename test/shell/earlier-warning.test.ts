// @vitest-environment happy-dom
// The warning for changes an earlier version never sent: it stands over the app until the person discards
// them, and discarding removes them.
import { SITE } from '../../src/engine/prefs/site';
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import type { Device } from '../../src/engine/prefs/device';
import { App } from '../../src/ui/shell/app';
import { installIos } from '../../src/ui/kit';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

installIos();

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) {
    await act(() => render(null, host!));
    host.remove();
    host = undefined;
  }
});

async function mountApp(origin: Origin) {
  const budget = createBudget(origin.tab());
  const device: Device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    bank: origin.bank,
    view: origin.view,
    site: SITE,
  };
  host = document.body.appendChild(document.createElement('div'));
  await act(() => render(createElement(App, { budgets: budget, device }), host!));
  return host;
}

const warning = (host: HTMLElement) => host.querySelector('.earlier-warning');

describe('the warning', () => {
  it('stands over the app while unsent changes from an earlier version are on the phone', async () => {
    const origin = new Origin(sampleBudget());
    origin.data.set(
      'dollar-duty.queue',
      JSON.stringify([
        { payee: 'A', amount: -1 },
        { payee: 'B', amount: -2 },
      ]),
    );
    const host = await mountApp(origin);
    expect(warning(host)?.textContent).toContain('2 changes from an older version of Dollar Duty never reached YNAB4');
  });

  it('is not shown when there is nothing unsent, and the old data is gone', async () => {
    const origin = new Origin(sampleBudget());
    origin.data.set('dollar-duty.history', '[]');
    const host = await mountApp(origin);
    expect(warning(host)).toBeNull();
    expect(origin.data.has('dollar-duty.history')).toBe(false);
  });

  it('is dismissed by discarding the old changes, which removes them', async () => {
    const origin = new Origin(sampleBudget());
    origin.data.set('dollar-duty.queue', JSON.stringify([{ payee: 'A', amount: -1 }]));
    const host = await mountApp(origin);
    await act(() => warning(host)!.querySelector('button')!.click());
    expect(warning(host)).toBeNull();
    expect(origin.data.has('dollar-duty.queue')).toBe(false);
  });
});
