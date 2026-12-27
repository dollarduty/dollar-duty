// The register's cleared column: a reconciled transaction showed a filled "R", which read as one more state of the C;
// it is now a padlock, as YNAB draws a locked transaction. And the cleared fill was inflow's own green, as heavy as the
// figures beside it; it is now a step lighter in light and a step dimmer in dark, on the desktop and on the phone.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClearedMark } from '../../src/desktop/accounts/ClearedMark';
const html = (props: Parameters<typeof ClearedMark>[0]) => renderToStaticMarkup(createElement(ClearedMark, props));

describe('the cleared mark', () => {
  it('draws a reconciled transaction as a padlock, named Reconciled, and not as a control', () => {
    const out = html({ cleared: true, reconciled: true, onToggle: () => {} });
    expect(out).toContain('aria-label="Reconciled"');
    expect(out).toContain('<svg');
    expect(out).not.toContain('<button');
    expect(out).not.toMatch(/>R</);
  });
  it('draws an unreconciled one as the C, a toggle when it can change', () => {
    expect(html({ cleared: true, onToggle: () => {} })).toMatch(
      /<button[^>]*class="dd-cleared on"[^>]*aria-pressed="true"[^>]*>C<\/button>/,
    );
    expect(html({ cleared: false })).toMatch(/<span[^>]*class="dd-cleared"[^>]*>C<\/span>/);
  });
  it("names the column in its heading with the outlined C, not a cleared transaction's fill", () => {
    const out = html({ cleared: false, heading: true });
    expect(out).toMatch(/class="dd-cleared"[^>]*aria-label="Cleared"/);
  });
});
