// The command line on Node 18, whose globals are stood in for here: no `crypto`, and streams that refuse deflate-raw.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillIn } from '../../src/adapters/node/older-node';
import { readZip, writeZip } from '../../src/engine/sync/zip';

const native = { crypto: globalThis.crypto, CompressionStream, DecompressionStream };

const refusing = <T extends typeof CompressionStream | typeof DecompressionStream>(Native: T) => {
  // biome-ignore lint/complexity/useArrowFunction: `new` refuses an arrow function
  return function (format: 'gzip' | 'deflate' | 'deflate-raw') {
    if (format === 'deflate-raw') throw new TypeError("The argument 'format' is invalid. Received 'deflate-raw'");
    return new Native(format);
  } as unknown as T;
};

const node18 = () =>
  ({
    crypto: undefined,
    CompressionStream: refusing(CompressionStream),
    DecompressionStream: refusing(DecompressionStream),
  }) as unknown as typeof native;

describe('what an older Node lacks', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gets crypto, and zips that a current Node reads and writes alike', async () => {
    const entries = [
      {
        name: 'a.txt',
        data: new TextEncoder().encode('budget '.repeat(5000)),
        modified: new Date(2026, 0, 2, 3, 4, 6),
      },
    ];
    const byCurrent = await writeZip(entries);

    const on = node18();
    expect(() => new on.DecompressionStream('deflate-raw')).toThrow();
    fillIn(on);
    expect(on.crypto.randomUUID()).toMatch(/^[0-9a-f-]{36}$/);
    vi.stubGlobal('CompressionStream', on.CompressionStream);
    vi.stubGlobal('DecompressionStream', on.DecompressionStream);
    expect(await readZip(byCurrent)).toEqual(entries);
    const byOlder = await writeZip(entries);
    await expect(
      new Response(
        new Blob([new Uint8Array([255, 255, 255])]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
      ).arrayBuffer(),
    ).rejects.toThrow();

    vi.unstubAllGlobals();
    expect(await readZip(byOlder)).toEqual(entries);
  });

  it('leaves a current Node’s own in place', () => {
    const on = { ...native };
    fillIn(on);
    expect(on).toEqual(native);
  });
});
