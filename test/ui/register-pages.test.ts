// @vitest-environment happy-dom
// A register's older transactions past its newest 60 (src/ui/kit/pages.tsx): each call for more reads the next page,
// a faster one as many again as are read, the pages are read again when the register changes, another register starts
// with none, and a register come back to starts with as many as it had. The end of the list asks for the next page
// whenever it comes near, even if the list moves under it meanwhile.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import { ReadAhead } from '../../src/desktop/ui/read-ahead';
import { MorePages, usePages } from '../../src/ui/kit/pages';

const older = (n: number) => Array.from({ length: n }, (_, i) => `row${i}`);
let rows = older(150);
let reads = 0;
const read = (count: number) => {
  reads++;
  return { rows: rows.slice(0, count), more: count < rows.length };
};

let pages: ReturnType<typeof usePages<string>>;
function Register({ id, list, start }: { id: string; list: unknown; start?: number }) {
  pages = usePages(read, id, list, rows.length > 0, start);
  return createElement('p', { id: 'shown' }, String(pages.rows.length));
}

const shown = () => document.getElementById('shown')?.textContent;

it('reads a page of older rows at each call, until there are none, and starts again for another register', async () => {
  document.body.innerHTML = '<div id="app"></div>';
  const app = document.getElementById('app')!;
  const list = {};
  await act(() => render(createElement(Register, { id: 'a1', list }), app));
  expect([shown(), reads, pages.more]).toEqual(['0', 0, true]);

  await act(() => pages.showMore());
  expect(shown()).toBe('60');
  await act(() => pages.showMore(true));
  expect(shown()).toBe('120');
  await act(() => pages.showMore());
  expect(shown()).toBe('150');
  expect(pages.more).toBe(false);

  // A sync changes the register: the same pages are read again, so a row deleted since is gone.
  rows = older(149);
  const before = reads;
  await act(() => render(createElement(Register, { id: 'a1', list: {} }), app));
  expect([shown(), reads > before]).toEqual(['149', true]);

  await act(() => render(createElement(Register, { id: 'a2', list: {} }), app));
  expect([shown(), pages.more]).toEqual(['0', true]);

  render(null, app);
  await act(() => render(createElement(Register, { id: 'a2', list: {}, start: 120 }), app));
  expect(shown()).toBe('120');
});

const ends = {
  phone: (onMore: () => void) => createElement(MorePages, { more: true, onMore, shown: 40 }),
  desktop: (onMore: () => void) => createElement(ReadAhead, { more: true, onMore, shown: 40, children: 'Show more' }),
};
it.each(['phone', 'desktop'] as const)(
  '%s: reads on when the end comes near, though the list moves again before the page is asked for',
  async (view) => {
    // As a browser's: a new observer reports how things stand at the next frame, then only when that changes.
    const watching = new Set<() => void>();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        last: boolean | null = null;
        look = () => {
          const isIntersecting = top < 2000;
          if (isIntersecting === this.last) return;
          this.last = isIntersecting;
          this.report([{ isIntersecting }]);
        };
        constructor(readonly report: (seen: { isIntersecting: boolean }[]) => void) {}
        observe() {
          watching.add(this.look);
        }
        disconnect() {
          watching.delete(this.look);
        }
      },
    );
    let top = 5000;
    const place = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ top, bottom: top }) as DOMRect);
    const frame = (then?: () => void) =>
      act(() => {
        for (const look of [...watching]) look();
        then?.();
      });
    try {
      document.body.innerHTML = '<div id="app"></div>';
      const app = document.getElementById('app')!;
      let asked = 0;
      await act(() =>
        render(
          ends[view](() => asked++),
          app,
        ),
      );
      await frame();
      expect(asked).toBe(0);

      // Scrolled near the end; the days above it are then drawn taller, which pushes the end off again before React's effects.
      top = 1000;
      await frame(() => {
        top = 5000;
      });
      // Scrolled near it again before the next frame, so the browser sees no change to report.
      top = 1000;
      await frame();
      await frame();
      expect(asked).toBe(1);
      render(null, app);
    } finally {
      place.mockRestore();
      vi.unstubAllGlobals();
    }
  },
);
