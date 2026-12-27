// The register's cleared column: a reconciled transaction showed a filled "R", which read as one more state of the C;
// it is now a padlock, as YNAB draws a locked transaction. And the cleared fill was inflow's own green, as heavy as the
// figures beside it; it is now a step lighter in light and a step dimmer in dark, on the desktop and on the phone.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClearedMark } from '../../src/desktop/accounts/ClearedMark';

const ROOT = `${process.cwd()}/`;
const read = (file: string) => readFileSync(`${ROOT}${file}`, 'utf8');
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
    expect(html({ cleared: true, onToggle: () => {} })).toMatch(/<button[^>]*class="dd-cleared on"[^>]*aria-pressed="true"[^>]*>C<\/button>/);
    expect(html({ cleared: false })).toMatch(/<span[^>]*class="dd-cleared"[^>]*>C<\/span>/);
  });
  it("names the column in its heading with the outlined C, not a cleared transaction's fill", () => {
    const out = html({ cleared: false, heading: true });
    expect(out).toMatch(/class="dd-cleared"[^>]*aria-label="Cleared"/);
  });
});

describe("the cleared fill sits back from inflow's green", () => {
  const steps = (role: string) => {
    const m = read('src/desktop/look.css').match(new RegExp(`${role}: light-dark\\(var\\(--d-g-(\\d+)\\), var\\(--d-g-(\\d+)\\)\\)`));
    expect(m, role).toBeTruthy();
    return [Number(m![1]), Number(m![2])];
  };
  it('on the desktop: lighter in light, dimmer in dark', () => {
    const [inLight, inDark] = steps('--d-inflow');
    const [clLight, clDark] = steps('--d-cleared');
    expect(clLight).toBeGreaterThan(inLight);
    expect(clDark).toBeLessThan(inDark);
  });
  it('the register draws it, and the padlock, in that role', () => {
    const css = read('src/desktop/accounts/register.css');
    expect(css).toMatch(/\.dd-cleared\.on \{[^}]*background: var\(--d-cleared\)/);
    expect(css).toMatch(/\.dd-cleared\.locked \{[^}]*color: var\(--d-cleared\)/);
  });
  it('on the phone: its dot is drawn in --ios-cleared, not inflow', () => {
    const css = read('src/styles/accounts-tab/accounts.css');
    expect(css).toMatch(/\.cleared-dot\.on \{[^}]*background: var\(--ios-cleared\)/);
    expect(read('src/styles/tokens-shared.css')).toMatch(/--ios-cleared: #/);
  });
});
