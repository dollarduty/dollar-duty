// @vitest-environment happy-dom
// The landing page's headline: "dollar" goes once round the other money and rests on dollar, holds while the pointer is
// on it, stays put under reduced motion, and is always read out as the one plain sentence.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Headline, MONEY } from '../../src/ui/landing/headline';

let host: HTMLElement;
let reduced = false;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
  reduced = false;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const show = () => act(() => render(createElement(Headline), host));
const word = () => host.querySelector('.landing-money-measure')!.textContent;
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** A second at a time, so each word's own timer is set before the next second passes. */
async function words(seconds: number) {
  const seen = [word()];
  for (let i = 0; i < seconds; i++) {
    await wait(1000);
    if (word() !== seen.at(-1)) seen.push(word());
  }
  return seen;
}

describe('the headline’s money', () => {
  it('goes round once and rests on dollar', async () => {
    await show();
    expect(await words(60)).toEqual([...MONEY, 'dollar']);
    expect(await words(30)).toEqual(['dollar']);
  });

  it('is read out as one sentence whatever is drawn', async () => {
    await show();
    await words(5);
    expect(word()).not.toBe('dollar');
    expect(host.querySelector('h1 > :not([aria-hidden])')!.textContent).toBe('Every dollar has a job.');
    expect(host.querySelectorAll('h1 > :not([aria-hidden])')).toHaveLength(1);
  });

  it('holds while the pointer is on it, then goes on', async () => {
    await show();
    const h1 = host.querySelector('h1')!;
    const point = (type: string) => act(() => h1.dispatchEvent(new PointerEvent(type, { bubbles: true })));
    await point('pointerover');
    expect(await words(20)).toEqual(['dollar']);
    await point('pointerout');
    expect((await words(3)).at(-1)).toBe('euro');
  });

  it('stays on dollar under reduced motion', async () => {
    reduced = true;
    await show();
    expect(await words(20)).toEqual(['dollar']);
  });
});
