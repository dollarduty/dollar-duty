// The demo's folder fills itself on its first read (src/adapters/browser/demo.ts lazyIO). A fill that fails, as the
// demo budget's files fetched with no signal do, must not stay failed: the next read, "Try again", fills it afresh.
import { expect, it } from 'vitest';
import { lazyIO } from '../../src/adapters/browser/demo';
import { MemoryIO } from '../../src/engine/sync';

it('reads again after a fill that failed', async () => {
  let calls = 0;
  const io = lazyIO(async () => {
    calls++;
    if (calls === 1) throw new TypeError('Failed to fetch dynamically imported module');
    const m = new MemoryIO();
    m.files.set('/a.txt', 'kept');
    return m;
  });
  await expect(io.read('/a.txt')).rejects.toThrow('Failed to fetch');
  expect(await io.read('/a.txt')).toBe('kept');
  expect(calls).toBe(2);
});

it('fills once when the fill works', async () => {
  let calls = 0;
  const io = lazyIO(async () => {
    calls++;
    const m = new MemoryIO();
    m.files.set('/a.txt', 'kept');
    return m;
  });
  await Promise.all([io.read('/a.txt'), io.read('/a.txt')]);
  await io.read('/a.txt');
  expect(calls).toBe(1);
});
