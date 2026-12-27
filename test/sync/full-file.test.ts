// Budget.yfull written back (serializeFull) and the zip a .y4backup is (zip.ts), against desktop's own files.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFull, serializeFull } from '../../src/engine/sync/model';
import { readZip, writeZip } from '../../src/engine/sync/zip';

const FULL_FILES = [
  'test/fixtures/Test~D293CE43.ynab4/data1~D830554C/ACD9E8B4-8F14-601D-3F15-9A4E22298986/Budget.yfull',
  'test/fixtures/Two~D293CE43.ynab4/data1~D830554C/C1C51F1F-F6E1-65C3-259E-4EC56EEBFBA7/Budget.yfull',
  'test/fixtures/Two~D293CE43.ynab4/data1~D830554C/ACD9E8B4-8F14-601D-3F15-9A4E22298986/Budget.yfull',
  ...(process.env.EXTRA_FULL ? [process.env.EXTRA_FULL] : []),
];

/** The same JSON, whatever order an object's keys are in. */
const sorted = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(sorted)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, v]) => [k, sorted(v)]),
        )
      : x;

describe('serializeFull', () => {
  it.each(FULL_FILES)('writes back what desktop wrote: %s', (path) => {
    const text = readFileSync(path, 'utf8');
    const read = parseFull(text);
    const written = serializeFull(read.entities, read.knowledge ?? '', read.extraRoot);
    expect(sorted(JSON.parse(written))).toEqual(sorted(JSON.parse(text)));
    expect(Object.keys(JSON.parse(written)).slice(0, 6)).toEqual([
      'payees',
      'transactions',
      'accounts',
      'budgetMetaData',
      'monthlyBudgets',
      'fileMetaData',
    ]);
  });
});

describe('zip', () => {
  it('reads back what it writes, names, bytes and times', async () => {
    const enc = new TextEncoder();
    const entries = [
      { name: 'A-12.ynab4', data: enc.encode('{"payees": []}'.repeat(50)), modified: new Date(2026, 9, 26, 14, 3, 22) },
      { name: 'budgetSettings.ybsettings', data: enc.encode('<x/>'), modified: new Date(2026, 9, 26, 14, 3, 23) },
    ];
    const back = await readZip(await writeZip(entries));
    expect(back.map((e) => [e.name, new TextDecoder().decode(e.data), e.modified.getTime()])).toEqual([
      ['A-12.ynab4', '{"payees": []}'.repeat(50), new Date(2026, 9, 26, 14, 3, 22).getTime()],
      // Two-second steps, as a zip keeps times.
      ['budgetSettings.ybsettings', '<x/>', new Date(2026, 9, 26, 14, 3, 22).getTime()],
    ]);
  });

  it('refuses what is not a zip, and an entry that fails its check', async () => {
    await expect(readZip(new TextEncoder().encode('not a zip at all, no end record here'))).rejects.toThrow(
      'Not a zip file',
    );
    const zip = await writeZip([
      { name: 'a', data: new TextEncoder().encode('hello'), modified: new Date(2026, 0, 1) },
    ]);
    zip[14] ^= 0xff;
    // The local header's CRC is not the one read; break the central directory's instead.
    const central = zip.length - 22 - 46 - 1;
    zip[central + 16] ^= 0xff;
    await expect(readZip(zip)).rejects.toThrow('Damaged zip entry a');
  });
});
