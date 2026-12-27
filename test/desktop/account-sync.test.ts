// Sync lives at the sidebar's foot (2026-12-05): Sync now first in the account's menu, under when it last synced, ⌘S
// from anywhere, and nothing about sync left in the title bar; a problem's lasting sign is the avatar's dot, not a mark.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accountItems, isSyncKey, shortcuts } from '../../src/desktop/model/menubar';
import { LABEL, LINE } from '../../src/desktop/model/menu-items';

const ROOT = new URL('../../', import.meta.url).pathname;
const source = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8');
const key = (k: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe('the account menu’s sync', () => {
  const items = (sync: { said: string; syncing: boolean }) => accountItems({ amountsHidden: false, sync, mac: true });

  it('comes first: when it last synced, then Sync now with its key, then a line', () => {
    const [said, now, line] = items({ said: 'Synced 3 min ago', syncing: false });
    expect(said).toMatchObject({ type: LABEL, text: 'Synced 3 min ago' });
    expect(now).toMatchObject({ name: 'sync', text: 'Sync now', key: '⌘S', disabled: false });
    expect(line).toBe(LINE);
  });

  it('cannot be asked again while a sync runs', () => {
    expect(items({ said: 'Syncing…', syncing: true })[1]).toMatchObject({ name: 'sync', disabled: true });
  });
});

describe('Sync now’s key', () => {
  it('is ⌘S on a Mac and Ctrl+S elsewhere, with no other modifier', () => {
    expect(isSyncKey(key('s', { metaKey: true }), true)).toBe(true);
    expect(isSyncKey(key('S', { metaKey: true }), true)).toBe(true);
    expect(isSyncKey(key('s', { ctrlKey: true }), false)).toBe(true);
    expect(isSyncKey(key('s', { ctrlKey: true }), true)).toBe(false);
    expect(isSyncKey(key('s', { metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(isSyncKey(key('s'), true)).toBe(false);
  });

  it('is listed in Keyboard shortcuts', () => {
    expect(shortcuts(true)).toContainEqual({ where: 'Anywhere', keys: '⌘S', what: 'Sync now' });
  });
});

describe('the title bar', () => {
  it('has no Sync button, sync words or problem mark left', () => {
    const bar = source('src/desktop/app/Titlebar.tsx');
    expect(bar).not.toMatch(/aria-label="Sync"|syncNote|dd-problem-mark|useProblem/);
    expect(source('src/desktop/app/chrome.css')).not.toMatch(/\.dd-problem-mark|\.dd-sync-note/);
  });

  it('the account chip carries the sync line and the avatar’s dot', () => {
    const chip = source('src/desktop/app/AccountMenu.tsx');
    expect(chip).toMatch(/className="dd-account-sync"/);
    expect(chip).toMatch(/className="dd-account-avatar"[^>]*data-tone=\{dot\}/);
  });
});
