// A desktop page drawn whole over a budget made of the entities a test gives, on 20 October 2026, and the ways a test
// works it. `closePage` in an afterEach takes it down.
import './dom';
import { act, render } from './render';
import { createElement, type ReactNode } from 'react';
import { expect, vi } from 'vitest';
import { DesktopProvider } from '../../src/desktop/data/context';
import type { Device } from '../../src/engine/prefs/device';
import type { Prefs } from '../../src/engine/prefs';
import { SITE } from '../../src/engine/prefs/site';
import { createBudget } from './one-budget';
import { Origin } from './origin';
import { desktopBudget } from './phone';

let host: HTMLElement | undefined;

export async function openPage(
  entities: Record<string, unknown>[],
  page: ReactNode,
  prefs: Partial<Prefs> = {},
): Promise<HTMLElement> {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 20, 12) });
  const origin = new Origin(desktopBudget(entities));
  origin.now = Date.now();
  const budget = createBudget(origin.tab());
  budget.open('/YNAB/Test~D293CE43.ynab4');
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  origin.settings.prefs.set({ ...origin.settings.prefs.get(), ...prefs });
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  const root = document.body.appendChild(document.createElement('div'));
  host = root;
  await act(() => render(createElement(DesktopProvider, { budgets: budget, device, children: page }), root));
  await settle();
  return root;
}

export async function closePage() {
  const root = host;
  if (root) await act(() => render(null, root));
  root?.remove();
  host = undefined;
  localStorage.clear();
  vi.useRealTimers();
}

/** Lets a frame's work and the drawing after it finish. */
export const settle = () => act(() => new Promise((r) => setTimeout(r, 40)));

export async function click(el: Element | null | undefined, init: MouseEventInit = {}) {
  expect(el, 'there to click').toBeTruthy();
  await act(() =>
    (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })),
  );
  await settle();
}

export async function key(init: KeyboardEventInit, on: EventTarget = document.body) {
  await act(() => on.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
  await settle();
}
