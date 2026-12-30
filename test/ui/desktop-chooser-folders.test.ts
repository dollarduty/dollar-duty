// @vitest-environment happy-dom
// The desktop's Open a budget chooser lists the budgets in the YNAB folder first, and Dropbox beside it browses all of
// Dropbox's folders, as Settings → Budget does on the phone, so a YNAB 4 budget kept anywhere in Dropbox can be opened.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Budgets, Choice } from '../../src/engine/budget/session';
import { BudgetChooser } from '../../src/desktop/app/BudgetChooser';
import { DesktopProvider } from '../../src/desktop/data/context';
import { CHOOSE_A_FOLDER } from '../../src/engine/words/budget-picker';

const HOME = '/YNAB/Home~11111111.ynab4';
const OUTSIDE = '/Clients/Other~22222222.ynab4';
const lists: Record<string, Choice[]> = {
  root: [{ path: HOME, name: 'Home', kind: 'budget', edited: null }],
  '/': [{ path: '/Clients', name: 'Clients', kind: 'folder', edited: null }],
  '/Clients': [{ path: OUTSIDE, name: 'Other', kind: 'budget', edited: null }],
};

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  document.body.innerHTML = '';
});

async function show(options: { lists?: Record<string, Choice[]>; current?: string } = {}) {
  const byPath = options.lists ?? lists;
  const find = vi.fn((path?: string) =>
    Promise.resolve({ choices: byPath[path ?? 'root'] ?? [], problem: null as never }),
  );
  const open = vi.fn(async () => undefined);
  const budgets = { find, open, newBudgetRules: async () => 'ynab4' } as unknown as Budgets;
  // New Budget starts from the choices kept on this device: none here, so the defaults.
  const settings = { section: (_name: string, defaults: unknown) => ({ get: () => defaults, set: () => {} }) };
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(DesktopProvider, {
        budgets,
        device: { settings } as never,
        children: createElement(BudgetChooser, { current: options.current ?? HOME, onCancel: () => {} }),
      }),
      host!,
    ),
  );
  return { find, open };
}

/** A button by its exact words: a place, or a folder of the path. */
const exact = (text: string) => buttons().find((b) => b.textContent === text);
const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>('button')];
const button = (text: string) => buttons().find((b) => b.textContent?.includes(text));
const path = () => [...document.body.querySelectorAll('.dd-files-path bdi')].map((s) => s.textContent).join('/');
const shownText = () => document.body.textContent ?? '';

describe('the desktop budget chooser', () => {
  it('browses Dropbox folders and opens a YNAB4 budget kept outside the YNAB folder', async () => {
    const { find, open } = await show();
    await vi.waitFor(() => expect(button('Home')).toBeDefined());
    expect(find).toHaveBeenCalledWith(undefined);
    await act(() => exact('Dropbox')!.click());
    await vi.waitFor(() => expect(find).toHaveBeenCalledWith('/'));
    await vi.waitFor(() => expect(button('Clients')).toBeDefined());

    await act(() => button('Clients')!.click());
    await vi.waitFor(() => expect(find).toHaveBeenCalledWith('/Clients'));
    await vi.waitFor(() => expect(button('Other')).toBeDefined());
    expect(path()).toBe('Dropbox/Clients');

    await act(() => button('Other')!.click());
    expect(open).toHaveBeenCalledWith(OUTSIDE);
  });

  it('goes back up by the path, and to the YNAB folder list by its place', async () => {
    const { find } = await show();
    await vi.waitFor(() => expect(button('Home')).toBeDefined());
    await act(() => exact('Dropbox')!.click());
    await vi.waitFor(() => expect(button('Clients')).toBeDefined());
    await act(() => button('Clients')!.click());
    await vi.waitFor(() => expect(path()).toBe('Dropbox/Clients'));

    await act(() => document.body.querySelector<HTMLButtonElement>('.dd-files-path button')!.click());
    await vi.waitFor(() => expect(find).toHaveBeenLastCalledWith('/'));
    await act(() => exact('YNAB folder')!.click());
    await vi.waitFor(() => expect(find).toHaveBeenLastCalledWith(undefined));
  });

  it('lists the newest edit first, tells same-named budgets apart by folder, and does not open the open budget again', async () => {
    const root: Choice[] = [
      { path: '/YNAB/Archive/Home~33333333.ynab4', name: 'Home', kind: 'budget', edited: '2024-01-02T00:00:00Z' },
      { path: HOME, name: 'Home', kind: 'budget', edited: '2026-01-02T00:00:00Z' },
      { path: '/YNAB/Trip~44444444.ynab4', name: 'Trip', kind: 'budget', edited: '2025-01-02T00:00:00Z' },
    ];
    const { open } = await show({ lists: { root } });
    const rows = () => [...document.body.querySelectorAll<HTMLButtonElement>('[data-row]')];
    await vi.waitFor(() =>
      expect(rows().map((r) => r.textContent)).toEqual(['HomeYNAB', 'TripYNAB', 'HomeYNAB / Archive']),
    );
    await act(() => rows()[0].click());
    expect(open).not.toHaveBeenCalled();
    await act(() => rows()[2].click());
    expect(open).toHaveBeenCalledWith('/YNAB/Archive/Home~33333333.ynab4');
    // One is opening: another can't be picked over it.
    await act(() => rows()[1].click());
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('offers Choose a Folder when the YNAB folder has no budgets, in the same words as the phone', async () => {
    const { find } = await show({ lists: { root: [], '/': [] } });
    await vi.waitFor(() => expect(button(CHOOSE_A_FOLDER)).toBeDefined());
    await act(() => button(CHOOSE_A_FOLDER)!.click());
    await vi.waitFor(() => expect(find).toHaveBeenCalledWith('/'));
    await vi.waitFor(() => expect(shownText()).toContain('There are no YNAB4 budgets in this folder.'));
  });

  it('is a dialog over the app, its Import and New Budget too, whether a budget is open or none is', async () => {
    const card = () => document.body.querySelector('.k-overlay .dd-launch-card')?.getAttribute('aria-label');
    for (const current of [HOME, ''])
      for (const [form, heading] of [
        ['Import budget', 'Import budget'],
        ['New budget', 'New Budget'],
      ]) {
        await show({ current });
        await vi.waitFor(() => expect(button('Home')).toBeDefined());
        expect(card()).toBe('Open a budget');
        await act(() => button(form)!.click());
        expect(card()).toBe(heading);
        await act(() => render(null, host!));
        host!.remove();
      }
  });
});
