// @vitest-environment happy-dom
// The landing page's reports: each is a film once it is in view, fetched whole because Safari won't play one from our
// server, and a picture where a film can't be had, won't play or shouldn't.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Reports } from '../../src/ui/landing/reports';

let host: HTMLElement;
let see: (seen: boolean) => Promise<void>;
let near: () => Promise<void>;
let asked: string[];
beforeEach(() => {
  asked = [];
  // The tests' own DOM asks for reduced motion (support/dom.ts); these are about what moves.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(tell: (all: { isIntersecting: boolean }[]) => void, { rootMargin }: IntersectionObserverInit = {}) {
        const say = (isIntersecting: boolean) => act(async () => tell([{ isIntersecting }]));
        if (rootMargin) near = () => say(true);
        else see = say;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.replace(/.*reports\//, ''));
    return { ok: true, blob: async () => new Blob(['film']) };
  });
  // Node's own refuses happy-dom's Blob.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:film');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  document.documentElement.dataset.theme = 'light';
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const show = () => act(() => render(createElement(Reports), host));
const on = () => host.querySelector<HTMLElement>('.landing-report[data-on]')!;
/** Lets what is on its way arrive and be drawn, then checks. */
const settled = async (check: () => void) => {
  await act(() => new Promise<void>((done) => setTimeout(done, 20)));
  check();
};

it('asks for no film until it is near, and once in view plays the report’s in the page’s theme and readies the next', async () => {
  await show();
  expect(asked).toEqual([]);
  await see(true);
  await settled(() => expect(on().dataset).toMatchObject({ report: 'spending', film: 'true' }));
  expect(on().querySelector('video')!.src).toMatch(/^blob:/);
  expect(asked).toEqual(['spending-light.mp4', 'trends-light.mp4']);
});

it('readies the first film on its first frame as it nears, without playing it', async () => {
  await show();
  await near();
  const video = on().querySelector('video')!;
  await settled(() => expect(video.src).toMatch(/^blob:/));
  expect(on().dataset.film).toBeUndefined();
  await act(async () => void video.dispatchEvent(new Event('loadeddata')));
  expect(on().dataset).toMatchObject({ report: 'spending', film: 'true' });
  expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  expect(asked).toEqual(['spending-light.mp4']);
});

it('goes back to the picture when the theme changes, as a film is of one theme', async () => {
  await show();
  await see(true);
  await settled(() => expect(on().dataset.film).toBe('true'));
  document.documentElement.dataset.theme = 'dark';
  await settled(() => expect(on().dataset.film).toBeUndefined());
  await act(() => host.querySelectorAll<HTMLButtonElement>('fieldset button')[2].click());
  await settled(() => expect(on().dataset).toMatchObject({ report: 'net-worth', film: 'true' }));
  expect(asked).toContain('net-worth-dark.mp4');
});

it('with reduced motion asks for no film and stays on the first report’s picture until one is picked', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  await show();
  await see(true);
  expect(host.querySelector('button[aria-label="Play"]')).not.toBeNull();
  await act(() => host.querySelectorAll<HTMLButtonElement>('fieldset button')[1].click());
  await settled(() => expect(on().dataset.report).toBe('trends'));
  expect(on().dataset.film).toBeUndefined();
  expect(asked).toEqual([]);
});

it.each([
  [
    'the browser refuses to play',
    () => vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('NotAllowedError')),
  ],
  ['the film does not arrive', () => vi.stubGlobal('fetch', async () => ({ ok: false, status: 503 }))],
])('shows the picture when %s', async (_, breakIt) => {
  breakIt();
  await show();
  await see(true);
  await act(() => host.querySelectorAll<HTMLButtonElement>('fieldset button')[4].click());
  await settled(() => expect(on().dataset.report).toBe('age-of-money'));
  expect(on().dataset.film).toBeUndefined();
});
