// @vitest-environment happy-dom
// What a problem report gathers (src/feedback/trail.ts): the app's own fixed words, and never anything from a budget.
import { expect, it } from 'vitest';
import { readFeedback, RECENT } from '../../src/feedback/message';
import { contextNow, errorCode, followForReports, noteScreen } from '../../src/feedback/trail';

type Listener = Parameters<Parameters<typeof followForReports>[1]['watch']>[0];

it('gathers screens, kinds of change, the sync and the last error, and the Worker takes it', () => {
  let tell: Listener = () => {};
  const view = {
    rules: 'nynab' as const,
    path: '/YNAB/Secret Budget',
    status: { kind: 'error', problem: { kind: 'failed', reason: 'Acme $40' } },
  };
  const stop = followForReports('desktop', {
    watch: (l) => {
      tell = l;
      return () => {};
    },
    opened: () => ({ view: () => view }),
  });
  noteScreen('accounts');
  noteScreen('accounts');
  // Receipts carry more than their kind; only the kind is kept.
  tell({
    told: [
      { kind: 'recorded', done: 'money-moved', entry: 'Secret' },
      { kind: 'refused', verb: 'undo' },
      { kind: 'not-sent', label: 'Acme', reason: '$40' },
    ] as never,
  });
  window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('Acme $40') }));
  const context = contextNow();
  stop();
  expect(context).toMatchObject({ view: 'desktop', screen: 'accounts', rules: 'nynab', sync: 'error-failed' });
  expect(context.recent.map((r) => r.what)).toEqual([
    'screen-accounts',
    'money-moved',
    'undo-refused',
    'not-sent',
    'error',
  ]);
  expect(context.error).toMatch(/^TypeError/);
  expect(JSON.stringify(context)).not.toMatch(/Secret|Acme|40\b(?!:)/);
  expect(
    readFeedback({
      text: 'x',
      version: '1',
      commit: 'a',
      built: '2026-12-22',
      device: 'desktop',
      homeScreen: false,
      context,
    })?.context,
  ).toEqual(context);
});

it('keeps only the newest entries', () => {
  for (let i = 0; i < RECENT + 5; i++) noteScreen(i % 2 ? 'budget' : 'reports-spending');
  expect(contextNow().recent).toHaveLength(RECENT);
});

it('reads an error’s place from each browser’s stack, never its message', () => {
  const error = (stack: string) => Object.assign(new RangeError('Groceries'), { stack });
  expect(
    errorCode(
      error(
        'RangeError: Groceries\n    at Row (https://dollarduty.org/assets/index-ab12.js:1:234)\n    at https://dollarduty.org/assets/react-9.js:2:5',
      ),
    ),
  ).toBe('RangeError at index-ab12.js:1:234 at react-9.js:2:5');
  expect(
    errorCode(
      error('Row@https://dollarduty.org/assets/index-ab12.js:1:234\n@https://dollarduty.org/assets/react-9.js:2:5'),
    ),
  ).toBe('RangeError at index-ab12.js:1:234 at react-9.js:2:5');
  expect(errorCode(error('RangeError: Groceries'))).toBe('RangeError');
  expect(errorCode('Groceries')).toBe('Error');
});
