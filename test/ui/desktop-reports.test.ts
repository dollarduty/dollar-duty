// @vitest-environment happy-dom
// Desktop's reports and File → Export on the phone: the reports' date choices and list filters
// (src/ui/tabs/reports/report-filters.ts), and the Export sheet saving into Dropbox's Exports folder
// (src/ui/sheets/entry/export-sheet.tsx).
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ExportFile } from '../../src/engine/budget/reports';
import { ExportSheet } from '../../src/ui/sheets/entry/export-sheet';
import { datePresets, datesLabel } from '../../src/ui/tabs/reports/report-filters';

const MONTHS = [
  '2025-10',
  '2025-11',
  '2025-12',
  '2026-01',
  '2026-02',
  '2026-03',
  '2026-04',
  '2026-05',
  '2026-06',
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
];

describe('dates', () => {
  it("offers desktop's quick choices within the months a report covers", () => {
    expect(datePresets(MONTHS, '2026-10-26')).toEqual([
      { label: 'This Month', from: '2026-10', to: '2026-10' },
      { label: 'Latest 3 Months', from: '2026-08', to: '2026-10' },
      { label: 'This Year', from: '2026-01', to: '2026-11' },
      { label: 'Last Year', from: '2025-10', to: '2025-12' },
      { label: 'All Dates', from: '2025-10', to: '2026-11' },
    ]);
  });

  it('names the months chosen: a quick choice, else the months', () => {
    const presets = datePresets(MONTHS, '2026-10-26');
    const filter = { accounts: null, categories: null, payees: null };
    expect(datesLabel({ ...filter, from: '2026-08', to: '2026-10' }, presets, 'en-US')).toBe('Latest 3 Months');
    expect(datesLabel({ ...filter, from: '2026-02', to: '2026-02' }, presets, 'en-US')).toBe('Feb 2026');
    expect(datesLabel({ ...filter, from: '2026-02', to: '2026-05' }, presets, 'en-US')).toBe('Feb 2026 to May 2026');
  });
});

describe('Export', () => {
  const files: ExportFile[] = [
    { name: 'Home as of 2026-10-26 203 PM-Budget.csv', type: 'text/csv', text: '﻿"Month"\n' },
  ];

  async function shown(saveExports: (f: ExportFile[]) => Promise<string>) {
    const root = document.createElement('div');
    document.body.append(root);
    const exporter = { export: vi.fn(() => files), saveExports: vi.fn(saveExports) };
    await act(async () =>
      render(createElement(ExportSheet, { exporter, budgetOnly: true, onClose: () => undefined }), root),
    );
    const tap = async (label: string) => {
      const button = [...root.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label));
      await act(async () => button?.click());
    };
    return { root, exporter, tap };
  }

  it('saves the files into Exports beside the budget, as desktop does, and can share them too', async () => {
    const { root, exporter, tap } = await shown(async () => '/YNAB/Exports');
    await tap('Export Budget to CSV');
    expect(exporter.export).toHaveBeenCalledWith('budget-csv', undefined);
    expect(exporter.saveExports).toHaveBeenCalledWith(files);
    await vi.waitFor(() =>
      expect(root.textContent).toContain('Saved to /YNAB/Exports in Dropbox: Home as of 2026-10-26 203 PM-Budget.csv'),
    );
    expect([...root.querySelectorAll('button')].some((b) => b.textContent === 'Share…')).toBe(true);
  });

  it('says why when Dropbox could not take them, and still offers Share…', async () => {
    const { root, tap } = await shown(async () =>
      Promise.reject(new Error('Saving to Dropbox needs a connection. Share the files instead.')),
    );
    await tap('Export Budget to CSV');
    await vi.waitFor(() =>
      expect(root.textContent).toContain('Saving to Dropbox needs a connection. Share the files instead.'),
    );
    expect([...root.querySelectorAll('button')].some((b) => b.textContent === 'Share…')).toBe(true);
  });
});
