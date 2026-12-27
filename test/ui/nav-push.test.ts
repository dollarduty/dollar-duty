// @vitest-environment happy-dom
// A push (src/ui/kit/nav-stack.ts) slides the page under it along, as UINavigationController does, rather than hiding it
// at once; and a page's own slide ends it, not an animation inside the page.
import { describe, expect, it, vi } from 'vitest';
import { defineNavStack, whenEnds } from '../../src/ui/kit/nav-stack';

const page = () => document.createElement('ios-page');
const slotChanged = (stack: HTMLElement) =>
  stack.shadowRoot?.querySelector('slot:not([name])')?.dispatchEvent(new Event('slotchange'));

describe('pushing a page', () => {
  it('keeps the page under in view, moving, until the new page is in', () => {
    defineNavStack();
    const stack = document.createElement('ios-nav-stack');
    stack.append(page());
    document.body.append(stack);
    slotChanged(stack);
    expect(stack.hasAttribute('pushing')).toBe(false);
    const top = page();
    top.getAnimations = () => [{ animationName: 'push' } as unknown as Animation];
    stack.append(top);
    slotChanged(stack);
    expect(stack.hasAttribute('pushing')).toBe(true);
    top.dispatchEvent(new AnimationEvent('animationend', { animationName: 'push' }));
    expect(stack.hasAttribute('pushing')).toBe(false);
    stack.remove();
  });

  it('waits for the page’s own animation, not one bubbling up from inside it', () => {
    const p = page();
    const spinner = document.createElement('div');
    p.append(spinner);
    const then = vi.fn();
    whenEnds(p, 'push', then);
    spinner.dispatchEvent(new AnimationEvent('animationend', { animationName: 'spin', bubbles: true }));
    expect(then).not.toHaveBeenCalled();
    p.dispatchEvent(new AnimationEvent('animationend', { animationName: 'push' }));
    expect(then).toHaveBeenCalledOnce();
  });
});
