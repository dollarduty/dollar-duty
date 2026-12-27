// The command line's state file (src/adapters/node): what could not be written to it is not kept in memory either, or a
// change the person was told had failed would go up with the next sync.
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeEnv } from '../../src/adapters/node';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'node-state-'));
});
afterEach(() => {
  chmodSync(folder, 0o700);
  rmSync(folder, { recursive: true, force: true });
});

describe('the state file, when it cannot be written', () => {
  it('leaves what is kept as it was, and takes the same write once it can', () => {
    const file = join(folder, 'state.json');
    const { journal } = createNodeEnv({ state: file, folder }).env;
    journal.setItem('a', 'before');
    const written = readFileSync(file, 'utf8');

    chmodSync(folder, 0o500);
    expect(() => journal.setItem('a', 'after')).toThrow();
    expect(() => journal.setItem('b', 'new')).toThrow();
    expect(() => journal.removeItem('a')).toThrow();
    expect([journal.getItem('a'), journal.getItem('b')]).toEqual(['before', null]);
    expect(readFileSync(file, 'utf8')).toBe(written);

    chmodSync(folder, 0o700);
    journal.setItem('b', 'new');
    journal.removeItem('a');
    const again = createNodeEnv({ state: file, folder }).env.journal;
    expect([again.getItem('a'), again.getItem('b')]).toEqual([null, 'new']);
  });
});
