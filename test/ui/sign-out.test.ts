// @vitest-environment happy-dom
// Signing out drops everything waiting on this phone, in every budget, not just the open one. So Settings says
// what would be lost, budget by budget, and offers to sync it first; it signs out only once nothing is left.
import { act } from '../support/render';
import '../support/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSettings } from '../support/settings';

let settings: Awaited<ReturnType<typeof openSettings>>;
afterEach(async () => {
  await settings.close();
});

const view = (waiting: number, waitingElsewhere: { name: string; waiting: number }[] = []) => ({
  waiting,
  waitingElsewhere,
});

async function signOut(v: ReturnType<typeof view>, syncAll: () => Promise<string> = async () => '') {
  const onSignOut = vi.fn();
  const onSyncAll = vi.fn(syncAll);
  settings = await openSettings(v, { onSyncAll, onSignOut });
  await settings.tap('Sign Out of Dropbox');
  return { onSignOut, onSyncAll };
}
const button = (text: string) => settings.button(text);
const click = (el: Element | undefined) => act(() => (el as HTMLElement).click());
const asked = () => settings.host.querySelector('.ios-action-backdrop') !== null;
const question = () => settings.host.querySelector('.ios-action-title')?.textContent ?? null;

describe('signing out', () => {
  it('says how many changes the open budget would lose, and offers to sync them first', async () => {
    await signOut(view(2));
    expect(question()).toBe('2 changes not synced yet will be discarded.');
    expect(button('Sign Out')).toBeDefined();
    expect(button('Sync First')).toBeDefined();
  });

  it('names every budget that would lose changes, open or not', async () => {
    await signOut(view(2, [{ name: 'Other', waiting: 1 }]));
    expect(question()).toBe('2 changes in Home and 1 change in Other not synced yet will be discarded.');
    await settings.close();
    await signOut(view(0, [{ name: 'Other', waiting: 3 }]));
    expect(question()).toBe('3 changes in Other not synced yet will be discarded.');
    expect(button('Sync First')).toBeDefined();
  });

  it('asks without a warning, and with nothing to sync first, when nothing waits', async () => {
    await signOut(view(0));
    expect(asked()).toBe(true);
    expect(question()).toBeNull();
    expect(button('Sync First')).toBeUndefined();
  });

  it('syncs first and then signs out, once nothing is left waiting', async () => {
    const { onSyncAll, onSignOut } = await signOut(view(1, [{ name: 'Other', waiting: 1 }]));
    await click(button('Sync First'));
    expect(onSyncAll).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(onSignOut).toHaveBeenCalledOnce());
  });

  it('stays signed in when syncing first left something, says why, and asks again', async () => {
    const { onSyncAll, onSignOut } = await signOut(view(1), async () => "Couldn't sync: you're offline.");
    await click(button('Sync First'));
    await act(() => onSyncAll.mock.results[0].value);
    expect(question()).toBe("Couldn't sync: you're offline. 1 change not synced yet will be discarded.");
    expect(onSignOut).not.toHaveBeenCalled();
    await click(button('Sign Out'));
    await vi.waitFor(() => expect(onSignOut).toHaveBeenCalledOnce());
  });
});
