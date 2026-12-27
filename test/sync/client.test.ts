// A device file is ours by its clientId, never by the app's name, so the app can be renamed (src/engine/sync/client.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOLLAR_DUTY_CLIENT_ID } from '../../harness/ynab4-files';
import { kindOf } from '../../src/engine/sync/letters';
import { APP_NAME, CLIENT_ID, isOurDevice } from '../../src/engine/sync';

const SRC = join(__dirname, '../../src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) =>
    statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : /\.tsx?$/.test(n) ? [join(dir, n)] : [],
  );

describe('which device files are ours', () => {
  it('keeps the clientId every device file was written with', () => {
    // Changing this disowns every device the app has registered: they turn "Other" and can't be adopted.
    expect(CLIENT_ID).toBe('bb4afeb9-33c5-4050-8119-719b50ce7e3e');
    expect(DOLLAR_DUTY_CLIENT_ID).toBe(CLIENT_ID);
  });

  it('knows its devices whatever the app is called', () => {
    const renamed = { YNABVersion: 'Some Other Name', deviceType: 'Web', clientId: CLIENT_ID };
    expect(isOurDevice(renamed)).toBe(true);
    expect(kindOf(renamed)).toBe('ours');
  });

  it('does not take a device for ours by its name or its type', () => {
    for (const d of [
      { YNABVersion: APP_NAME, deviceType: 'Web' },
      { YNABVersion: 'YNAB4 Mobile Web', deviceType: 'Web' },
      { YNABVersion: APP_NAME, deviceType: 'Web', clientId: 'someone-else' },
    ]) {
      expect(isOurDevice(d)).toBe(false);
      expect(kindOf(d)).toBe('other');
    }
    expect(
      kindOf({ YNABVersion: 'Desktop version: YNAB 4 v4.3.855', deviceType: 'Desktop (AIR), OS:Mac OS 26.5.1' }),
    ).toBe('desktop');
    expect(kindOf({ YNABVersion: 'iOS 3.4.3 (263)', deviceType: 'iPhone' })).toBe('ynab-app');
  });

  it('names the app only in client.ts, and nothing compares the name', () => {
    const broken = files(SRC)
      .map((f) => [relative(SRC, f), readFileSync(f, 'utf8')] as const)
      .filter(
        ([f, text]) =>
          f !== 'engine/sync/client.ts' &&
          (text.includes(CLIENT_ID) ||
            /[=!]==?\s*(APP_NAME|'Dollar Duty')|(APP_NAME|'Dollar Duty')\s*[=!]==?/.test(text)),
      )
      .map(([f]) => f);
    expect(broken).toEqual([]);
  });
});
