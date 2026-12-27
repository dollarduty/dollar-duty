// Create New Budget (src/engine/sync/create-budget.ts): desktop's name rules, its write order, and what a create cut
// off part-way, or run twice, leaves behind. That the files are desktop's own is test/golden-create.test.ts.
import { describe, expect, it } from 'vitest';
import { ProtocolViolation, ValidatingIO } from '../../harness/validator';
import {
  budgetNameProblem,
  createBudget,
  MemoryIO,
  type NewBudget,
  newBudgetEntities,
  uniqueBudgetName,
} from '../../src/engine/sync';
import { parseMeta } from '../../src/engine/sync/formats';
import { parseFull, serializeFull } from '../../src/engine/sync/model';

const ME = { deviceGUID: '11111111-2222-4333-8444-555555555555', friendlyName: 'Test phone' };
const PERSONAL: NewBudget = { type: 'Personal', currencyLocale: 'en_US', dateLocale: 'en_US' };
const hexes = () => {
  let n = 0;
  return () => (0xa0000000 + n++).toString(16).toUpperCase();
};

/** A MemoryIO whose `n`th create (from 1) fails as a lost connection would. */
class CutOff extends MemoryIO {
  private creates = 0;
  constructor(private readonly n: number) {
    super();
  }
  override async create(path: string, content: string) {
    if (++this.creates === this.n) throw new Error('the connection dropped');
    return super.create(path, content);
  }
}

describe('a budget name', () => {
  it('is refused as desktop refuses it', () => {
    expect(budgetNameProblem('   ')).toBe('Give the budget a name');
    expect(budgetNameProblem('Home~2')).toContain('cannot contain ~');
    for (const c of ['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
      expect(budgetNameProblem(`A${c}B`)).toContain('cannot contain');
    expect(budgetNameProblem('Shop & Co (2)')).toBeNull();
  });

  it('is made unique as getUniqueName makes it: any case, counting from the name without its own " (n)"', () => {
    expect(uniqueBudgetName('Home', ['Work'])).toBe('Home');
    expect(uniqueBudgetName('Home', ['home'])).toBe('Home (2)');
    expect(uniqueBudgetName('Home', ['Home', 'Home (2)'])).toBe('Home (3)');
    expect(uniqueBudgetName('Home (2)', ['Home', 'Home (2)'])).toBe('Home (3)');
  });
});

describe('createBudget', () => {
  it('writes the device file, the full file, readme.txt and Budget.ymeta last, each created and each passing the validator', async () => {
    const io = new ValidatingIO(new MemoryIO(), { shapes: null, unverified: 'fail', may: { create: true } });
    const made = await createBudget(io, '/YNAB', 'Home', PERSONAL, ME, '2026-11', hexes());
    expect(made.path).toBe('/YNAB/Home~A0000000.ynab4');
    expect(made.dataFolder).toBe('data1~A0000001');
    expect(io.writes).toEqual([
      { op: 'create', path: `${made.path}/data1~A0000001/devices/A.ydevice` },
      { op: 'create', path: `${made.path}/data1~A0000001/${ME.deviceGUID}/Budget.yfull` },
      { op: 'create', path: `${made.path}/readme.txt` },
      { op: 'create', path: `${made.path}/Budget.ymeta` },
    ]);
    expect(io.own).toEqual({ deviceGUID: ME.deviceGUID, shortDeviceId: 'A' });
  });

  it('makes a budget the sync reads: the meta points at the data folder and the full file holds the knowledge the device claims', async () => {
    const io = new MemoryIO();
    const made = await createBudget(io, '/YNAB', 'Home', PERSONAL, ME, '2026-11', hexes());
    expect(parseMeta(await io.read(`${made.path}/Budget.ymeta`)).relativeDataFolderName).toBe(made.dataFolder);
    const device = JSON.parse(await io.read(`${made.path}/${made.dataFolder}/devices/A.ydevice`));
    const full = parseFull(await io.read(`${made.path}/${made.dataFolder}/${ME.deviceGUID}/Budget.yfull`));
    expect(device).toMatchObject({
      shortDeviceId: 'A',
      deviceGUID: ME.deviceGUID,
      knowledge: 'A-63',
      knowledgeInFullBudgetFile: 'A-63',
      hasFullKnowledge: true,
    });
    expect(made.knowledge).toBe('A-63');
    expect(full.entities.get('A2')).toMatchObject({
      budgetType: 'Personal',
      currencyLocale: 'en_US',
      dateLocale: 'en_US',
    });
    expect([...full.entities.values()].filter((e) => e.entityType === 'monthlyBudget')).toHaveLength(27);
  });

  it('refuses a name desktop refuses, writing nothing', async () => {
    const io = new MemoryIO();
    await expect(createBudget(io, '/YNAB', 'Home: 2', PERSONAL, ME, '2026-11', hexes())).rejects.toThrow(
      'cannot contain',
    );
    expect(io.files.size).toBe(0);
  });

  for (const n of [1, 2, 3, 4]) {
    it(`cut off at its create #${n} leaves no Budget.ymeta, and touches no other budget`, async () => {
      const io = new CutOff(n);
      io.files.set('/YNAB/Work~12345678.ynab4/Budget.ymeta', 'other');
      await expect(createBudget(io, '/YNAB', 'Home', PERSONAL, ME, '2026-11', hexes())).rejects.toThrow(
        'the connection dropped',
      );
      expect([...io.files.keys()].filter((p) => p.endsWith('Budget.ymeta'))).toEqual([
        '/YNAB/Work~12345678.ynab4/Budget.ymeta',
      ]);
      expect(io.files.get('/YNAB/Work~12345678.ynab4/Budget.ymeta')).toBe('other');
    });
  }

  it('run again after a cut-off create, or twice, makes a new budget beside the first and never writes over it', async () => {
    const io = new CutOff(3);
    await expect(createBudget(io, '/YNAB', 'Home', PERSONAL, ME, '2026-11', hexes())).rejects.toThrow();
    const before = new Map(io.files);
    const again = await createBudget(io, '/YNAB', 'Home', PERSONAL, ME, '2026-11', hexes());
    const third = await createBudget(io, '/YNAB', 'home', PERSONAL, ME, '2026-11', () => 'B0000000');
    expect(again.name).toBe('Home (2)');
    expect(third.name).toBe('home (3)');
    for (const [p, text] of before) expect(io.files.get(p)).toBe(text);
  });
});

describe('the validator on a create', () => {
  const at = '/YNAB/Home~A0000000.ynab4';
  const data = `${at}/data1~A0000001`;
  const device = JSON.stringify({
    formatVersion: '1.2',
    deviceGUID: ME.deviceGUID,
    shortDeviceId: 'A',
    hasFullKnowledge: true,
    knowledge: 'A-63',
    knowledgeInFullBudgetFile: 'A-63',
    lastDataVersionFullyKnown: '4.2',
    highestDataVersionImported: null,
    friendlyName: 'x',
    YNABVersion: 'x',
    deviceType: 'Web',
  });
  const meta = JSON.stringify({ TED: 0, formatVersion: '2', relativeDataFolderName: 'data1~A0000001' });
  const fresh = () => new ValidatingIO(new MemoryIO(), { shapes: null, unverified: 'collect', may: { create: true } });

  it('refuses Budget.ymeta before the full file and readme', async () => {
    const io = fresh();
    await io.create(`${data}/devices/A.ydevice`, device);
    await expect(io.create(`${at}/Budget.ymeta`, meta)).rejects.toBeInstanceOf(ProtocolViolation);
  });

  it('refuses a create into a budget folder that already holds files', async () => {
    const io = new ValidatingIO(new MemoryIO(new Map([[`${at}/Budget.ymeta`, 'someone else']])), {
      shapes: null,
      unverified: 'collect',
      may: { create: true },
    });
    await expect(io.create(`${data}/devices/A.ydevice`, device)).rejects.toBeInstanceOf(ProtocolViolation);
  });

  it('refuses a meta pointing at another data folder, and a create without may.create', async () => {
    const io = fresh();
    await io.create(`${data}/devices/A.ydevice`, device);
    await io.create(
      `${data}/${ME.deviceGUID}/Budget.yfull`,
      serializeFull(newBudgetEntities(PERSONAL, '2026-11').entities, 'A-63'),
    );
    await io.create(`${at}/readme.txt`, 'readme');
    await expect(io.create(`${at}/Budget.ymeta`, meta.replace('A0000001', 'FFFFFFFF'))).rejects.toBeInstanceOf(
      ProtocolViolation,
    );
    const strict = new ValidatingIO(new MemoryIO(), { shapes: null, unverified: 'collect' });
    await strict.create(`${data}/devices/A.ydevice`, device);
    await expect(strict.create(`${data}/${ME.deviceGUID}/Budget.yfull`, '{}')).rejects.toBeInstanceOf(
      ProtocolViolation,
    );
  });
});
