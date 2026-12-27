// An import's review (src/engine/import/review.ts): what both views draw between choosing a file and the new budget.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ImportSource } from '../../src/engine/budget/session';
import { createImportReview, parseNynab } from '../../src/engine/import';
import { budget } from './household';

const DAY = '2026-11-21';
const plan = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const settled = (review: ReturnType<typeof createImportReview>) =>
  vi.waitFor(() => expect(review.get().made).not.toBeNull());
const host = (write: (source: ImportSource) => Promise<string>) => {
  const log: string[] = [];
  return {
    log,
    write: (s: ImportSource) => {
      log.push('write');
      return write(s);
    },
    onWriting: (on: boolean) => void log.push(`writing ${on}`),
    open: (path: string) => void log.push(`open ${path}`),
  };
};

describe('an import’s review', () => {
  it('converts on starting, and is ready once every account matches', async () => {
    const review = createImportReview({ plan: plan() }, DAY, 'en-US');
    review.start();
    expect(review.ready()).toBe(false);
    await settled(review);
    expect(review.get().rules).toBe('nynab');
    expect(review.ready()).toBe(true);
    review.setName('');
    expect(review.ready()).toBe(false);
  });

  it('converts again for another format, keeping the last one on show, and not for another way to write money', async () => {
    const review = createImportReview({ plan: plan() }, DAY, 'en-US');
    review.start();
    await settled(review);
    const { made, formats, look } = review.get();
    if (!formats || !look) throw new Error('no formats');
    review.setFormats({ ...formats, look: { ...look, placement: 'after' } });
    expect(review.get().made).toBe(made);
    review.setFormats({ ...formats, dateLocale: 'en_GB', look });
    expect(review.get().made).toBeNull();
    expect(review.get().shown).toBe(made);
    await settled(review);
    expect(review.get().made?.formats.dateLocale).toBe('en_GB');
  });

  it('offers YNAB 4’s numbers where new YNAB’s can’t be kept, and takes them', async () => {
    const review = createImportReview({ plan: budget() }, '2026-02-15', 'en-US');
    review.start();
    await vi.waitFor(() => expect(review.get().instead).toBe(true));
    expect(review.ready()).toBe(false);
    review.setRules('ynab4');
    await settled(review);
    expect(review.get().instead).toBe(false);
    expect(review.ready()).toBe(true);
  });

  it('writes once, then opens what it wrote', async () => {
    const review = createImportReview({ plan: plan() }, DAY, 'en-US');
    review.start();
    await settled(review);
    review.setName('Brought over');
    const h = host(async (s) => `/YNAB/${s.name}`);
    await Promise.all([review.run(h), review.run(h)]);
    expect(h.log).toEqual(['writing true', 'write', 'open /YNAB/Brought over']);
  });

  it('says why a write failed, and can be tried again', async () => {
    const review = createImportReview({ plan: plan() }, DAY, 'en-US');
    review.start();
    await settled(review);
    const h = host(async () => Promise.reject(new Error('storage full')));
    await review.run(h);
    expect(h.log).toEqual(['writing true', 'write', 'writing false']);
    expect(review.get()).toMatchObject({ importing: null, failure: new Error('storage full') });
    expect(review.ready()).toBe(true);
  });

  it('writes nothing when it is stopped while converting', async () => {
    const review = createImportReview({ plan: plan() }, DAY, 'en-US');
    review.start();
    await settled(review);
    const h = host(async () => 'never');
    const run = review.run(h);
    review.stop();
    await run;
    expect(h.log).not.toContain('write');
    expect(review.get()).toMatchObject({ importing: null, failure: null });
  });
});
