// @vitest-environment happy-dom
// What a problem report gathers (src/feedback/trail.ts): the app's own fixed words, the error and where it happened,
// and never anything from a budget other than what an error's own message may quote.
import { expect, it } from 'vitest';
import { MAX_ERROR_FRAMES, MAX_ERROR_MESSAGE, readFeedback, RECENT } from '../../src/feedback/message';
import { contextNow, errorCode, errorMessage, followForReports, noteScreen } from '../../src/feedback/trail';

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
  window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('Cannot change the id of an item') }));
  const context = contextNow();
  stop();
  expect(context).toMatchObject({
    view: 'desktop',
    screen: 'accounts',
    rules: 'nynab',
    sync: 'error-failed',
    errorMessage: 'Cannot change the id of an item',
  });
  expect(context.recent.map((r) => r.what)).toEqual([
    'screen-accounts',
    'money-moved',
    'undo-refused',
    'not-sent',
    'error',
  ]);
  expect(context.error).toMatch(/^TypeError/);
  expect(JSON.stringify(context)).not.toMatch(/Secret|Acme/);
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

it('reads an error’s kind, message and place from each browser’s stack', () => {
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
  expect(errorMessage(new RangeError('Cannot change the id of an item'))).toBe('Cannot change the id of an item');
  expect(errorMessage(new Error(' line one\n line two '))).toBe('line one line two');
  const long = 'x'.repeat(MAX_ERROR_MESSAGE + 10);
  expect(errorMessage(new Error(long))).toBe(`${'x'.repeat(MAX_ERROR_MESSAGE - 1)}…`);
  expect(errorMessage(new Error('   '))).toBeUndefined();
  expect(errorMessage('Groceries')).toBe('Groceries');
});

it('puts the app’s own frames before library frames and keeps the last few', () => {
  const vendor = Array.from(
    { length: MAX_ERROR_FRAMES + 2 },
    (_, i) => `    at fn (https://dollarduty.org/assets/react-aria-${i}.js:1:${i + 1})`,
  );
  const error = Object.assign(new RangeError('Groceries'), {
    stack: [
      'RangeError: Groceries',
      ...vendor,
      '    at TargetEditor (https://dollarduty.org/assets/desktop-ab12.js:7:89)',
      '    at https://dollarduty.org/assets/index-cd34.js:2:5',
    ].join('\n'),
  });
  const code = errorCode(error);
  expect(code).toBe(
    'RangeError at desktop-ab12.js:7:89 at index-cd34.js:2:5 at react-aria-0.js:1:1 at react-aria-1.js:1:2 at react-aria-2.js:1:3 at react-aria-3.js:1:4 at react-aria-4.js:1:5 at react-aria-5.js:1:6',
  );
  expect(code.split(' at ')).toHaveLength(MAX_ERROR_FRAMES + 1);
});
