// The replay of the create goldens YNAB 4 desktop made (test/fixtures/golden/create). Plain
// Vitest, on any machine: Dollar Duty creates each budget in the month desktop made it in, and a device must read the two
// the same: the folder's layout, Budget.ymeta, the device file's knowledge and every entity of the full file. The starting
// categories are desktop's here, given to Dollar Duty's create; its own, and its readme.txt, must not be YNAB's.
// The controls below prove the comparer can fail.
import { describe, expect, it } from 'vitest';
import { categoriesOf, compareCreated, createCases, goldenBudget, phoneCreate } from '../harness/golden-create-cases';

const golden = createCases();

describe('create goldens', () => {
  it('exist', () => {
    expect(golden.map((c) => c.name)).toEqual(['create-business', 'create-personal']);
  });

  for (const c of golden) {
    it(`${c.name}: Dollar Duty creates what desktop created`, async () => {
      expect(compareCreated(goldenBudget(c), await phoneCreate(c, goldenBudget(c)))).toEqual([]);
    });
  }
});

describe("Dollar Duty's own starting categories and readme.txt", () => {
  for (const c of golden) {
    it(`${c.name}: are not copies of YNAB4's`, async () => {
      const desktop = goldenBudget(c);
      const ours = await phoneCreate(c);
      const groups = categoriesOf(ours);
      expect(groups.length).toBeGreaterThan(0);
      const theirs = new Set(categoriesOf(desktop).map(([name]) => name));
      expect(groups.filter(([name]) => theirs.has(name) && name !== 'Giving')).toEqual([]);
      const lines = (b: { files: Map<string, string> }) =>
        (b.files.get('readme.txt') ?? '')
          .split('\r\n')
          .map((l) => l.trim())
          .filter(Boolean);
      expect(lines(ours).length).toBeGreaterThan(0);
      expect(lines(ours).filter((l) => lines(desktop).includes(l))).toEqual([]);
    });
  }
});

describe('the create comparer can fail', () => {
  const c = golden.find((x) => x.name === 'create-personal');
  if (!c) throw new Error('the golden create-personal is missing: restore test/fixtures/golden/create from git');
  const edit = async (change: (files: Map<string, string>, data: string) => void) => {
    const phone = await phoneCreate(c, goldenBudget(c));
    const data = JSON.parse(phone.files.get('Budget.ymeta') ?? '{}').relativeDataFolderName;
    change(phone.files, data);
    return compareCreated(goldenBudget(c), phone);
  };
  const full = (files: Map<string, string>) => [...files.keys()].find((p) => p.endsWith('Budget.yfull')) ?? '';

  it('a renamed category', async () => {
    expect(await edit((f) => f.set(full(f), (f.get(full(f)) ?? '').replace('"Groceries"', '"Grocery"')))).not.toEqual(
      [],
    );
  });
  it('two swapped category ids', async () => {
    expect(
      await edit((f) =>
        f.set(
          full(f),
          (f.get(full(f)) ?? '').replaceAll('"A16"', '"X"').replaceAll('"A17"', '"A16"').replaceAll('"X"', '"A17"'),
        ),
      ),
    ).not.toEqual([]);
  });
  it('a month dropped', async () => {
    expect(
      await edit((f) =>
        f.set(
          full(f),
          JSON.stringify({
            ...JSON.parse(f.get(full(f)) ?? ''),
            monthlyBudgets: JSON.parse(f.get(full(f)) ?? '').monthlyBudgets.slice(1),
          }),
        ),
      ),
    ).not.toEqual([]);
  });
  it('a device claiming other knowledge', async () => {
    expect(
      await edit((f, d) =>
        f.set(`${d}/devices/A.ydevice`, (f.get(`${d}/devices/A.ydevice`) ?? '').replaceAll('A-63', 'A-62')),
      ),
    ).not.toEqual([]);
  });
  it('a readme left out', async () => {
    expect(await edit((f) => f.delete('readme.txt'))).not.toEqual([]);
  });
  it('a meta pointing elsewhere', async () => {
    expect(
      await edit((f) =>
        f.set('Budget.ymeta', JSON.stringify({ TED: 0, formatVersion: '2', relativeDataFolderName: 'data1~FFFFFFFF' })),
      ),
    ).not.toEqual([]);
  });
});
