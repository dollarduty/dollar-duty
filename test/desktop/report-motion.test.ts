// @vitest-environment happy-dom
// The reports' shared entrance: the first showing of a report's view animates, coming back to the same view shows the
// final state at once, and changing what the report shows (a new period, lens or filter) plays the entrance again.
// Background data updates keep the same view and do not replay it, and StrictMode's double mount still animates once.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { REPORT_ENTER_MS, resetReportMotion, useReportEntrance } from '../../src/desktop/reports/motion';

const realMatchMedia = globalThis.matchMedia;

function Probe({ id, view, data = 0 }: { id: string; view: string; data?: number }) {
  const entrance = useReportEntrance(id, view);
  return createElement('div', {
    'data-active': String(entrance.active),
    'data-ms': String(entrance.ms),
    'data-run': String(entrance.run),
    'data-data': String(data),
  });
}

const probe = () => document.querySelector<HTMLElement>('[data-active]');
const state = () => ({
  active: probe()?.dataset.active === 'true',
  ms: Number(probe()?.dataset.ms),
  run: Number(probe()?.dataset.run),
});

let host: HTMLElement;

beforeEach(() => {
  resetReportMotion();
  // support/dom asks for reduced motion; these tests check the full entrance as a browser plays it.
  globalThis.matchMedia = ((query: string) =>
    Object.create(realMatchMedia(query), { matches: { value: false } })) as typeof matchMedia;
  host = document.body.appendChild(document.createElement('div'));
});

afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
  globalThis.matchMedia = realMatchMedia;
  vi.useRealTimers();
});

describe('report entrance once per session', () => {
  test('the first show animates, returning to the same view does not, and a changed period does', async () => {
    const periodA = '2026-09|2026-10|*|*|*|category|';
    const periodB = '2026-10|2026-11|*|*|*|category|';
    await act(() => render(createElement(Probe, { id: 'spending', view: periodA }), host));
    expect(state()).toMatchObject({ active: true, ms: REPORT_ENTER_MS, run: 0 });

    // Leaving the report (another report, budget or accounts) and coming back to the same view: instant.
    await act(() => render(null, host));
    await act(() => render(createElement(Probe, { id: 'trends', view: periodA }), host));
    expect(state()).toMatchObject({ active: true, ms: REPORT_ENTER_MS });
    await act(() => render(null, host));
    await act(() => render(createElement(Probe, { id: 'spending', view: periodA }), host));
    expect(state()).toMatchObject({ active: false, ms: 0 });

    // Changing the period while the report is open replays the entrance.
    await act(() => render(createElement(Probe, { id: 'spending', view: periodB }), host));
    expect(state()).toMatchObject({ active: true, ms: REPORT_ENTER_MS, run: 1 });

    // Navigating away and back to the changed period is instant again.
    await act(() => render(null, host));
    await act(() => render(createElement(Probe, { id: 'spending', view: periodB }), host));
    expect(state()).toMatchObject({ active: false, ms: 0 });
  });

  test('StrictMode double-mount still animates, and a background data update does not replay it', async () => {
    vi.useFakeTimers();
    const viewA = '2026-09|2026-10|*|*|*|category|';
    const viewB = '2026-10|2026-11|*|*|*|category|';
    const strict = (view: string, data = 0) =>
      createElement(StrictMode, null, createElement(Probe, { id: 'net-worth', view, data }));

    await act(() => render(strict(viewA), host));
    expect(state()).toMatchObject({ active: true, ms: REPORT_ENTER_MS, run: 0 });
    await act(() => vi.advanceTimersByTime(REPORT_ENTER_MS));
    expect(state().active).toBe(false);

    // A sync changes the data behind the same view: the entrance has played and stays settled.
    await act(() => render(strict(viewA, 42), host));
    expect(state()).toMatchObject({ active: false, ms: REPORT_ENTER_MS, run: 0 });

    // Changing what the report shows starts the entrance again.
    await act(() => render(strict(viewB, 42), host));
    expect(state()).toMatchObject({ active: true, ms: REPORT_ENTER_MS, run: 1 });

    await act(() => render(null, host));
    await act(() => render(strict(viewB, 42), host));
    expect(state()).toMatchObject({ active: false, ms: 0 });
  });
});
