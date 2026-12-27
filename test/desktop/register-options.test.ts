// The desktop register's two Toolkit options (Save Transaction on Enter, Deselect Transactions on Save): off by
// default, kept in the browser's settings, and wired to the register's Enter key and save path.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSettings, defaultPrefs } from '../../src/engine/prefs';
import { memoryKeyValue } from '../../src/engine/kv';
import { clearsSelectionOnSave, enterBehavior } from '../../src/desktop/model/register-options';

const src = (p: string) => readFileSync(`${process.cwd()}/src/desktop/${p}`, 'utf8');

describe('the register options', () => {
  it('keep the current register as the default: Enter adds another, and saves leave rows selected', () => {
    expect(defaultPrefs('')).toMatchObject({ saveOnEnter: false, deselectOnSave: false });
    expect(enterBehavior(false)).toBe('another');
    expect(enterBehavior(true)).toBe('save');
    expect(clearsSelectionOnSave(true, false)).toBe(false);
    expect(clearsSelectionOnSave(true, true)).toBe(true);
    expect(clearsSelectionOnSave(false, true)).toBe(false);
  });

  it('are kept in this browser beside the other settings', () => {
    const storage = memoryKeyValue();
    const settings = createSettings(storage, { prefix: 'dollar-duty.', defaultAppKey: '' });
    settings.prefs.set({ saveOnEnter: true, deselectOnSave: true });
    const again = createSettings(storage, { prefix: 'dollar-duty.', defaultAppKey: '' });
    expect(again.prefs.get()).toMatchObject({ saveOnEnter: true, deselectOnSave: true });
  });

  it('are set on the desktop Settings window', () => {
    const settings = src('app/SettingsWindow.tsx');
    expect(settings).toContain('Save transaction on Enter');
    expect(settings).toContain('Deselect transactions on save');
  });
});
