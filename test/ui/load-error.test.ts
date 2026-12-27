// @vitest-environment happy-dom
// A budget that can't be loaded (src/ui/tabs/budget/load-error.tsx): offered its latest backup in desktop's words, or
// only the error when there is none.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import type { Backup } from '../../src/engine/budget/session';
import { LoadError } from '../../src/ui/tabs/budget/load-error';

const backup: Backup = {
  file: 'Backup_2026-10-26T09-00-00_A_G.y4backup',
  time: new Date(),
  letter: 'A',
  deviceGUID: 'G',
};

async function shown(backups: Backup[], restoreLatest = vi.fn(async () => backups[0] ?? null)) {
  const root = document.createElement('div');
  await act(async () =>
    render(createElement(LoadError, { budget: { backups: async () => backups, restoreLatest } }), root),
  );
  return { root, restoreLatest };
}

it('offers the latest backup, and restores on the tap', async () => {
  const { root, restoreLatest } = await shown([backup]);
  expect(root.textContent).toContain('Error Loading Budget. Restore from your most recent backup version?');
  expect(root.textContent).toContain('Would you like to load your latest saved version: Today at');
  await act(async () => root.querySelector('button')?.click());
  expect(restoreLatest).toHaveBeenCalledOnce();
});

it('says why when no backup could be loaded', async () => {
  const { root } = await shown(
    [backup],
    vi.fn(async () => Promise.reject(new Error('Not a zip.'))),
  );
  await act(async () => root.querySelector('button')?.click());
  await vi.waitFor(() => expect(root.textContent).toContain('No backup could be loaded. Not a zip.'));
});

it('shows only the error without a backup', async () => {
  const { root } = await shown([]);
  expect(root.textContent).toBe('Could not load your budget yet.');
  expect(root.querySelector('button')).toBeNull();
});
