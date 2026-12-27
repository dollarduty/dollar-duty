// @vitest-environment happy-dom
// The reports' entrance keeps the chart subtree still while the headline figures count up: the tween re-renders only
// its own figure, and Recharts is not handed new props (or switched out of its animation mode) until the entrance lands.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BudgetView, Budgets } from '../../src/engine/budget/session';
import { emptyLog } from '../../src/engine/budget/changes/log';
import type { Device } from '../../src/engine/prefs/device';
import { buildReport, reportChoices } from '../../src/engine/budget/reports/reports';
import { currencyOf } from '../../src/engine/core/currency';
import type { Entity } from '../../src/engine/sync';
import { DesktopProvider } from '../../src/desktop/data/context';
import { defaultFilter } from '../../src/desktop/model/reports';
import { REPORT_ENTER_MS, resetReportMotion } from '../../src/desktop/reports/motion';
import { NetWorthReport } from '../../src/desktop/reports/NetWorthReport';

const chartCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock('recharts', async () => {
  const React = await import('react');
  const Box = ({ children }: { children?: ReactNode }) => React.createElement('div', null, children);
  return {
    ResponsiveContainer: Box,
    ComposedChart: ({ children, data }: { children?: ReactNode; data?: unknown }) => {
      chartCalls.count += 1;
      return React.createElement(
        'div',
        { 'data-mock-chart': 'composed', 'data-points': Array.isArray(data) ? data.length : 0 },
        children,
      );
    },
    Bar: ({
      children,
      dataKey,
      isAnimationActive,
    }: {
      children?: ReactNode;
      dataKey?: string;
      isAnimationActive?: boolean;
    }) => React.createElement('div', { 'data-mock-bar': dataKey, 'data-anim': String(isAnimationActive) }, children),
    Line: Box,
    ReferenceLine: Box,
    Tooltip: Box,
    XAxis: Box,
    YAxis: Box,
  };
});

const usd = currencyOf('en_US', 'USD', 'en_US');
const TODAY = '2026-11-05';
const E = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  {
    entityType: 'account',
    entityId: 'VISA',
    accountName: 'Visa',
    accountType: 'CreditCard',
    onBudget: true,
    sortableIndex: 1,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C0', masterCategoryId: 'M1', name: 'Food', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  {
    entityType: 'transaction',
    entityId: 'T0',
    accountId: 'CHK',
    date: '2026-09-01',
    amount: 2000,
    payeeId: 'P1',
    categoryId: 'Category/__ImmediateIncome__',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -500,
    payeeId: 'P1',
    categoryId: 'C0',
    cleared: 'Uncleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'VISA',
    date: '2026-10-02',
    amount: -100,
    payeeId: 'P1',
    categoryId: 'C0',
    cleared: 'Uncleared',
    accepted: true,
  },
] as unknown as Entity[];
const map = new Map(E.map((e) => [e.entityId, e]));
const choices = reportChoices(map, emptyLog(), TODAY);
const filter = { ...defaultFilter(choices), from: '2026-09', to: '2026-10' };
const report = buildReport(map, emptyLog(), 'net-worth', filter, TODAY);

const realMatchMedia = globalThis.matchMedia;
const realRaf = globalThis.requestAnimationFrame;
const realCancelRaf = globalThis.cancelAnimationFrame;
let host: HTMLElement;

beforeEach(() => {
  chartCalls.count = 0;
  resetReportMotion();
  // support/dom asks for reduced motion; this test checks the full entrance a browser plays.
  globalThis.matchMedia = ((query: string) =>
    Object.create(realMatchMedia(query), { matches: { value: false } })) as typeof matchMedia;
  host = document.body.appendChild(document.createElement('div'));
});

afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
  globalThis.matchMedia = realMatchMedia;
  globalThis.requestAnimationFrame = realRaf;
  globalThis.cancelAnimationFrame = realCancelRaf;
  vi.useRealTimers();
});

describe('a report entrance keeps its chart still while figures count up', () => {
  test('the chart subtree does not re-render on tween frames, and its animation stays on after the entrance timer', async () => {
    vi.useFakeTimers();
    // Drive the tweens' requestAnimationFrame by hand, as a browser frames them.
    let nextId = 0;
    let now = 0;
    const frames = new Map<number, FrameRequestCallback>();
    globalThis.requestAnimationFrame = (cb) => {
      frames.set(++nextId, cb);
      return nextId;
    };
    globalThis.cancelAnimationFrame = (id) => {
      frames.delete(id);
    };
    const frame = async (at: number) => {
      now = at;
      const due = [...frames.entries()];
      frames.clear();
      await act(() => {
        for (const [, cb] of due) cb(now);
      });
    };

    const view = { currency: usd, today: TODAY } as unknown as BudgetView;
    const opened = { view: () => view } as unknown as ReturnType<Budgets['opened']>;
    const budgets = { watch: () => () => {}, opened: () => opened } as unknown as Budgets;
    const tree = createElement(DesktopProvider, {
      budgets,
      device: {} as Device,
      children: createElement(NetWorthReport, { report, choices, filter, filters: null, exporter: null, go: () => {} }),
    });
    await act(() => render(tree, host));
    // Kick off the tween's zero-delay timeout, which queues its first frame.
    await act(() => vi.advanceTimersByTime(0));

    expect(chartCalls.count).toBe(1);
    const figure = () => host.querySelector('.dd-nw-value')?.textContent ?? '';
    const initial = figure();
    expect(initial).toBe('$0.00');

    for (const at of [16, 80, 160, 240, 320, 400, 480, 560, 640]) await frame(at);

    // The headline changed over the frames, but the chart subtree did not re-render once.
    expect(figure()).not.toBe(initial);
    expect(chartCalls.count).toBe(1);
    expect(host.querySelector('[data-mock-bar="debts"]')?.getAttribute('data-anim')).toBe('true');

    // The entrance timer settling flips active off; the chart stays in its animated mode instead of snapping.
    await act(() => vi.advanceTimersByTime(REPORT_ENTER_MS));
    await frame(700);
    expect(chartCalls.count).toBeLessThanOrEqual(2);
    expect(host.querySelector('[data-mock-bar="debts"]')?.getAttribute('data-anim')).toBe('true');
    expect(figure()).toBe('$1,400.00');
  });
});
