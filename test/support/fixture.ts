// The sample budget in test/fixtures, copied into an in-memory folder.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryIO } from '../../src/engine/sync';

export const BUDGET = '/YNAB/Test~D293CE43.ynab4';
export const DATA = `${BUDGET}/data1~D830554C`;
export const DESKTOP = `${DATA}/ACD9E8B4-8F14-601D-3F15-9A4E22298986`;
/** The sample budget's only account. */
export const ACCOUNT = '3192A8BB-0172-7830-F16F-9A65B6B6911B';

/** The sample budget at `at` (BUDGET by default), in `io` (a new folder by default). */
export function loadFixture(io = new MemoryIO(), at = BUDGET): MemoryIO {
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full, `${rel}/${name}`);
      else io.files.set(`${rel}/${name}`, readFileSync(full, 'utf8'));
    }
  };
  walk(join(__dirname, '..', 'fixtures', 'Test~D293CE43.ynab4'), at);
  return io;
}
