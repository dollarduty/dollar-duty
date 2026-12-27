// @vitest-environment happy-dom
// Right to left, the navigation stack (src/ui/kit/nav-stack.ts) is mirrored as iOS mirrors it: a page comes in from the
// left, and the drag back starts at the right edge and goes leftwards.
import { describe, expect, it } from 'vitest';
import { backward, defineNavStack, pops } from '../../src/ui/kit/nav-stack';

describe('the navigation stack, right to left', () => {
  it('pops on a drag leftwards, never on one rightwards', () => {
    expect(pops(backward(-200, true), backward(-0.1, true), 393)).toBe(true);
    expect(pops(backward(200, true), backward(2, true), 393)).toBe(false);
    expect(pops(backward(200, false), 0, 393)).toBe(true);
  });

  it('slides pages along the reading direction, and starts the drag at the leading edge', () => {
    defineNavStack();
    const stack = document.createElement('ios-nav-stack');
    document.body.append(stack);
    const css = stack.shadowRoot?.querySelector('style')?.textContent ?? '';
    for (const frame of ['push', 'pop', 'reveal', 'cover'])
      expect(css).toMatch(new RegExp(`@keyframes ${frame} \\{[^}]*var\\(--flow\\)`));
    expect(css).toMatch(/:host\(:dir\(rtl\)\) \{ --flow: -1; \}/);
    expect(css).toMatch(/\.edge \{[^}]*inset-inline-start: 0/);
  });
});
