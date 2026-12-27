import { describe, expect, it } from 'vitest';
import { ENTRY_CHOICES, rememberedDate } from '../../src/ui/sheets/entry/entry-choices';
import { AWAY_MS } from '../../src/ui/sheets/entry/open-to-entry';

describe('the date a new transaction opens on', () => {
  const today = '2026-11-02';
  const now = 1_800_000_000_000;
  const justNow = now - 60_000;

  it('is the remembered date when it is a real day saved moments ago', () => {
    expect(rememberedDate({ lastDate: '2026-10-03', savedAt: justNow }, today, now)).toBe('2026-10-03');
    expect(rememberedDate({ lastDate: '2028-02-29', savedAt: justNow }, today, now)).toBe('2028-02-29');
    expect(rememberedDate({ lastDate: '2026-10-03', savedAt: now - AWAY_MS + 1 }, today, now)).toBe('2026-10-03');
  });

  it('is today once no transaction has been saved for five minutes', () => {
    expect(AWAY_MS).toBe(5 * 60 * 1000);
    expect(rememberedDate({ lastDate: '2026-10-03', savedAt: now - AWAY_MS }, today, now)).toBe(today);
    expect(rememberedDate({ lastDate: '2026-10-03', savedAt: now - 86_400_000 }, today, now)).toBe(today);
  });

  it('is today when the save time is unknown (kept before it was) or not a time', () => {
    expect(
      rememberedDate({ lastDate: '2026-10-03' } as unknown as { lastDate: string; savedAt: number }, today, now),
    ).toBe(today);
    for (const savedAt of [0, -1, NaN, Infinity, '1800000000000', null, now + 60_000])
      expect(
        rememberedDate(
          { lastDate: '2026-10-03', savedAt } as unknown as { lastDate: string; savedAt: number },
          today,
          now,
        ),
      ).toBe(today);
  });

  it('is today when nothing is remembered yet', () => {
    expect(rememberedDate(ENTRY_CHOICES.defaults, today, now)).toBe(today);
  });

  it('is today when what is stored is not a real day', () => {
    for (const lastDate of ['x', '2026-13-01', '2026-02-30', '2026-10-3', '26-10-03', ' 2026-10-03', '2027-02-29'])
      expect(rememberedDate({ lastDate, savedAt: justNow }, today, now)).toBe(today);
  });

  it('is today when what is stored is not text', () => {
    for (const lastDate of [null, 20261003, undefined, { day: 3 }])
      expect(
        rememberedDate({ lastDate, savedAt: justNow } as unknown as { lastDate: string; savedAt: number }, today, now),
      ).toBe(today);
  });
});
