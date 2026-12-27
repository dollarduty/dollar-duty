// @vitest-environment happy-dom
// The edge drag that pops a page (src/ui/kit/nav-stack.ts): when a release pops, and what the bar shows while the page slides off.
import { describe, expect, it, vi } from 'vitest';
import { defineNavStack, type IosNavStack, pops } from '../../src/ui/kit/nav-stack';

describe('dragging a page back from the left edge', () => {
  it('pops past 40% of the width, or on a flick, and never when dragged left', () => {
    expect(pops(200, 0, 393)).toBe(true);
    expect(pops(100, 0.1, 393)).toBe(false);
    expect(pops(20, 0.9, 393)).toBe(true);
    expect(pops(-200, 2, 393)).toBe(false);
    expect(pops(0, 0, 393)).toBe(false);
  });
});

describe('going back', () => {
  const page = (heading: string) => {
    const p = document.createElement('ios-page');
    p.setAttribute('heading', heading);
    return p;
  };
  const stackOf = (...headings: string[]) => {
    defineNavStack();
    const stack = document.createElement('ios-nav-stack') as IosNavStack;
    stack.append(...headings.map(page));
    document.body.append(stack);
    const changed = () => stack.shadowRoot?.querySelector('slot:not([name])')?.dispatchEvent(new Event('slotchange'));
    changed();
    const top = stack.lastElementChild as HTMLElement;
    top.getAnimations = () => [{ animationName: 'pop' } as unknown as Animation];
    return {
      stack,
      top,
      changed,
      bar: () => [stack.shadowRoot?.querySelector('.title')?.textContent, stack.hasAttribute('deep')],
    };
  };

  it('shows the bar of the page under at once, while the top one is still sliding', () => {
    const { stack, top, changed, bar } = stackOf('Edit Categories', 'Family');
    expect(bar()).toEqual(['Family', true]);
    stack.pop();
    expect(stack.lastElementChild).toBe(top);
    expect(bar()).toEqual(['Edit Categories', false]);
    top.remove();
    changed();
    expect(bar()).toEqual(['Edit Categories', false]);
    stack.remove();
  });

  it('keeps Back when there is another page to go back to', () => {
    const { stack, bar } = stackOf('Edit Categories', 'Pet Care', 'Group');
    stack.pop();
    expect(bar()).toEqual(['Pet Care', true]);
    stack.remove();
  });

  it('gives the bar back to a page its owner keeps', () => {
    vi.useFakeTimers();
    const { stack, top, bar } = stackOf('Settings', 'Import');
    stack.pop();
    top.dispatchEvent(new AnimationEvent('animationend', { animationName: 'pop' }));
    vi.advanceTimersByTime(1000);
    expect(bar()).toEqual(['Import', true]);
    stack.remove();
    vi.useRealTimers();
  });
});
