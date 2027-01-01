// @vitest-environment happy-dom
// The desktop's Report a problem dialog: what was sent is shown before sending, the error message stands out, and the
// dialog fits long technical details.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, render } from '../support/render';
import { ReportDialog } from '../../src/desktop/app/ReportProblem';

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('shows the error message with its code locations and explains what goes with the report', async () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1512);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(828);
  host = document.createElement('div');
  document.body.append(host);
  const crash = Object.assign(new Error('Cannot change the id of an item'), {
    stack: [
      'Error: Cannot change the id of an item',
      '    at fn (https://dollarduty.org/assets/react-aria-647SNsWz.js:1:34670)',
      '    at TargetEditor (https://dollarduty.org/assets/desktop-ab12.js:1:2345)',
    ].join('\n'),
  });
  await act(() => render(createElement(ReportDialog, { crash, onClose: () => {} }), host!));
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain('Report a problem');
  expect(dialog?.textContent).toContain('last error’s own message');
  const details = dialog?.querySelector('.dd-report-details');
  expect(details?.getAttribute('aria-label')).toBe('Included with this report');
  expect(details?.textContent).toContain('Error message');
  expect(details?.textContent).toContain('Cannot change the id of an item');
  expect(details?.textContent).toContain('desktop-ab12.js:1:2345 at react-aria-647SNsWz.js:1:34670');
  expect(details?.querySelector('[data-detail="Error message"]')).not.toBeNull();
});
