// dollar-duty.json: which rules a budget's numbers follow, shared by every device through the budget's folder.
import { describe, expect, it } from 'vitest';
import { MemoryIO } from '../../src/engine/sync/memory-io';
import { createRules, RULES_FILE, readRules } from '../../src/engine/sync/rules-file';

const BUDGET = '/YNAB/Home~1A2B3C4D.ynab4';
const folder = () => new MemoryIO(new Map([[`${BUDGET}/Budget.ymeta`, '{}']]));

describe('a budget’s rules file', () => {
  it('reads YNAB4’s rules when the budget has none', async () => {
    expect(await readRules(folder(), BUDGET)).toEqual({ rules: 'ynab4' });
  });

  it('is made once, with the budget, and read back by any device', async () => {
    const io = folder();
    await createRules(io, BUDGET, 'nynab');
    expect(io.files.get(`${BUDGET}/${RULES_FILE}`)).toBe('{\n\t"rules": "nynab"\n}\n');
    expect(await readRules(io, BUDGET)).toEqual({ rules: 'nynab' });
    await expect(createRules(io, BUDGET, 'ynab4')).rejects.toThrow();
    expect(await readRules(io, BUDGET)).toEqual({ rules: 'nynab' });
  });

  it('names rules it doesn’t know rather than showing YNAB4’s numbers in their place', async () => {
    const io = folder();
    io.files.set(`${BUDGET}/${RULES_FILE}`, JSON.stringify({ rules: 'actual' }));
    expect(await readRules(io, BUDGET)).toEqual({ unknown: 'actual' });
  });

  it('refuses a file that isn’t JSON, and leaves it alone', async () => {
    const io = folder();
    io.files.set(`${BUDGET}/${RULES_FILE}`, 'not json');
    await expect(readRules(io, BUDGET)).rejects.toThrow('isn’t JSON');
    expect(io.files.get(`${BUDGET}/${RULES_FILE}`)).toBe('not json');
  });
});
