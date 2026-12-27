// @vitest-environment happy-dom
// The slim scroll indicator: it shows while something scrolls up or down, sits at the scroller's right edge, and fades away.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installScrollIndicator } from '../../src/ui/kit/scroll-indicator';

/** A scroller 400px tall holding 1200px, 300px wide with its left edge at 10px, scrolled to `top`. */
function scroller(top: number, attrs: Record<string, string> = {}, content = 1200) {
  const el = document.body.appendChild(document.createElement('div'));
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  Object.defineProperties(el, {
    clientHeight: { value: 400 },
    scrollHeight: { value: content },
    scrollTop: { value: top, writable: true },
  });
  el.getBoundingClientRect = () => ({
    top: 0,
    right: 310,
    left: 10,
    bottom: 400,
    width: 300,
    height: 400,
    x: 10,
    y: 0,
    toJSON() {},
  });
  return el;
}
const scrolled = (el: Element) => el.dispatchEvent(new Event('scroll'));
const thumb = () => document.querySelector<HTMLElement>('.ios-scroll-thumb')!;

beforeEach(() => {
  vi.useFakeTimers();
  installScrollIndicator();
});
afterEach(() => {
  vi.useRealTimers();
  document.querySelectorAll('body > div:not(.ios-scroll-thumb)').forEach((n) => {
    n.remove();
  });
  thumb().classList.remove('on');
});

describe('scroll indicator', () => {
  it('shows a thumb at the right edge, sized to what is in view, while the scroller moves', () => {
    const el = scroller(400);
    // Capturing listeners see a scroll event that does not bubble.
    el.dispatchEvent(new Event('scroll'));
    expect(thumb().classList.contains('on')).toBe(true);
    expect(thumb().style.height).toBe(`${(396 * 400) / 1200}px`);
    // Scrolled to the middle of 800px of travel: the thumb is halfway along its track, 3px wide and 2px in from the edge.
    expect(thumb().style.transform).toBe(`translate(${310 - 3 - 2}px, ${(396 - 132) / 2}px)`);
  });

  it('fades away shortly after the scrolling stops', () => {
    scrolled(scroller(100));
    vi.advanceTimersByTime(900);
    expect(thumb().classList.contains('on')).toBe(false);
  });

  it('starts the track under what is pinned at the top, when the scroller names it', () => {
    const el = scroller(400, { 'data-scroll-indicator-below': '.pin' });
    const pin = el.appendChild(document.createElement('div'));
    pin.className = 'pin';
    pin.getBoundingClientRect = () => ({
      top: 0,
      right: 310,
      left: 10,
      bottom: 84,
      width: 300,
      height: 84,
      x: 10,
      y: 0,
      toJSON() {},
    });
    scrolled(el);
    // Track = 400 - 84 (the pinned bottom, no padding here) - 4 = 312; the thumb is 312 * 400 / 1200 = 104 tall.
    // Halfway down the travel, so the thumb is halfway along the track: 84 + (312 - 104) / 2 = 188.
    expect(thumb().style.height).toBe('104px');
    expect(thumb().style.transform).toBe('translate(305px, 188px)');
  });

  it('falls back to the padding when the named element is not there', () => {
    scrolled(scroller(400, { 'data-scroll-indicator-below': '.missing' }));
    expect(thumb().style.height).toBe(`${(396 * 400) / 1200}px`);
    expect(thumb().style.transform).toBe(`translate(305px, ${(396 - 132) / 2}px)`);
  });

  it('stays hidden for a sideways scroll, a short page and an element that opts out', () => {
    const sideways = scroller(0);
    scrolled(sideways);
    expect(thumb().classList.contains('on')).toBe(false);
    scrolled(scroller(50, { 'data-no-scroll-indicator': '' }));
    expect(thumb().classList.contains('on')).toBe(false);
    scrolled(scroller(50, {}, 400));
    expect(thumb().classList.contains('on')).toBe(false);
  });
});
