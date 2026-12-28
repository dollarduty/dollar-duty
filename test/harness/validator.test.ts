// The protocol validator itself: every rule gets one input that must be refused, and the sample
// budget's own desktop-written files must pass. A validator that cannot fail proves nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assertOnlyOwnFilesChanged,
  checkDeviceFile,
  checkDiffFile,
  checkItem,
  deriveShapesFromBudgets,
  isDollarDutyDevice,
  isDesktopDevice,
  ProtocolViolation,
  type Shapes,
  ValidatingIO,
} from './validator';
import { MemoryIO } from '../../src/engine/sync';
import { FIXTURE_BUDGET, fixtureShapes } from '../support/validator-fixture';

const DATA = '/b.ynab4/data1~X';
const GUID = 'GUID-B';
const phone = { deviceGUID: GUID, shortDeviceId: 'B' };
const name = 'A-5,B-0_B-1.ydiff';
const payee = (extra: object = {}) => ({
  entityType: 'payee',
  entityId: 'P1',
  entityVersion: 'B-1',
  isTombstone: false,
  isResolvedConflict: false,
  madeWithKnowledge: null,
  name: 'Cafe',
  enabled: true,
  autoFillCategoryId: null,
  autoFillAmount: 0,
  autoFillMemo: null,
  targetAccountId: null,
  ...extra,
});
const diff = (items: object[], extra: object = {}) =>
  JSON.stringify({
    formatVersion: null,
    dataVersion: '4.2',
    shortDeviceId: 'B',
    deviceGUID: GUID,
    budgetDataGUID: null,
    startVersion: 'A-5,B-0',
    endVersion: 'A-5,B-1',
    publishTime: 'Sun Oct 18 16:58:44 GMT+0530 2026',
    items,
    ...extra,
  });
const device = (extra: object = {}) =>
  JSON.stringify({
    formatVersion: '1.2',
    deviceGUID: GUID,
    shortDeviceId: 'B',
    YNABVersion: 'Dollar Duty',
    deviceType: 'Web',
    friendlyName: 'Phone',
    hasFullKnowledge: false,
    knowledge: 'A-5,B-1',
    knowledgeInFullBudgetFile: null,
    lastDataVersionFullyKnown: '4.2',
    highestDataVersionImported: '4.2',
    ...extra,
  });

const kinds = (f: { kind: string }[]) => f.map((x) => x.kind);
const messages = (f: { message: string }[]) => f.map((x) => x.message).join('\n');

describe('shapes learned from the desktop-written sample', () => {
  it('learns every field desktop writes and takes nothing from Dollar Duty devices', async () => {
    const shapes = await fixtureShapes();
    expect(shapes.transaction.source).toBe('diff');
    expect(Object.keys(shapes.transaction.fields)).toContain('FITID');
    expect(shapes.monthlyBudget.source).toBe('snapshot');
    expect(shapes.monthlyCategoryBudget).toBeUndefined(); // the oracle has no instance of it

    // A Dollar Duty device in the folder must not teach the validator its own output.
    const io = new MemoryIO();
    io.files.set('/x.ynab4/Budget.ymeta', JSON.stringify({ relativeDataFolderName: 'data1' }));
    io.files.set('/x.ynab4/data1/devices/B.ydevice', device());
    io.files.set(`/x.ynab4/data1/${GUID}/${name}`, diff([payee({ madeUp: 1 })]));
    const derived = await deriveShapesFromBudgets(io, ['/x.ynab4']);
    expect(derived.shapes).toEqual({});
    expect(derived.skipped.map((s) => s.reason).join()).toMatch(/not a desktop device/);
  });

  it("accepts desktop's own diff items and device file", async () => {
    const shapes = await fixtureShapes();
    const data = `${FIXTURE_BUDGET}/data1~D830554C`;
    const guid = readdirSync(data).find((d) => d.length === 36)!;
    const file = readdirSync(`${data}/${guid}`).find((f) => f.endsWith('.ydiff'))!;
    expect(checkDiffFile(file, readFileSync(`${data}/${guid}/${file}`, 'utf8'), shapes)).toEqual([]);
    expect(checkDeviceFile('A.ydevice', readFileSync(`${data}/devices/A.ydevice`, 'utf8'), shapes)).toEqual([]);
  });
});

describe('shape check', () => {
  let shapes: Shapes;
  const check = async (item: object) => {
    shapes ??= await fixtureShapes();
    return checkItem(shapes, item as never, 'test');
  };

  it('passes an item with the fields desktop writes', async () => {
    expect(await check(payee())).toEqual([]);
  });

  it('refuses an unknown field, a missing field, a mistyped field', async () => {
    expect(kinds(await check(payee({ colour: 'red' })))).toEqual(['unknown-field']);
    const { name: _n, ...noName } = payee();
    expect(messages(await check(noName))).toMatch(/"name" is missing/);
    expect(messages(await check(payee({ enabled: 'yes' })))).toMatch(/"enabled" is string, desktop writes boolean/);
    expect(messages(await check(payee({ autoFillAmount: null })))).toMatch(/"autoFillAmount" is null/);
  });

  it('lets a reference field be null, and fields desktop leaves out when falsy be absent', async () => {
    expect(await check(payee({ name: null, targetAccountId: null }))).toEqual([]);
    const tx = {
      entityType: 'transaction',
      entityId: 'T',
      entityVersion: 'B-1',
      isTombstone: false,
      isResolvedConflict: false,
      madeWithKnowledge: null,
      accountId: 'A',
      date: '2026-10-01',
      amount: -1,
      cleared: 'Uncleared',
      accepted: true,
      categoryId: null,
      payeeId: null,
    };
    expect(await check(tx)).toEqual([]);
    const { accepted: _a, ...noAccepted } = tx;
    expect(messages(await check(noAccepted))).toMatch(/"accepted" is missing/);
  });

  it('refuses a parent that carries its separately-replicated children (spec A9)', async () => {
    const f = await check({
      entityType: 'monthlyBudget',
      entityId: 'MB/2026-10',
      entityVersion: 'B-1',
      isTombstone: false,
      isResolvedConflict: false,
      madeWithKnowledge: null,
      month: '2026-10-01',
      monthlySubCategoryBudgets: [],
    });
    expect(kinds(f)).toEqual(['child-list']);
  });

  it('reports what the oracle cannot judge as unverified, not as a pass', async () => {
    const f = await check({ entityType: 'monthlyCategoryBudget', entityId: 'MCB/2026-10/C', entityVersion: 'B-1' });
    expect(f).toMatchObject([{ severity: 'unverified', kind: 'no-shape', key: 'monthlyCategoryBudget' }]);
    const g = await check({
      entityType: 'monthlyBudget',
      entityId: 'MB/2026-10',
      entityVersion: 'B-1',
      isTombstone: false,
      isResolvedConflict: false,
      madeWithKnowledge: null,
      month: '2026-10-01',
      note: null,
    });
    expect(g).toMatchObject([{ severity: 'unverified', kind: 'unknown-field', key: 'monthlyBudget.note' }]);
  });
});

describe('diff envelope', () => {
  const check = (content: string, fileName = name) => checkDiffFile(fileName, content, null, phone);

  it('passes a well-formed diff', () => {
    expect(check(diff([payee()]))).toEqual([]);
  });

  it('refuses each way a diff can disagree with itself', () => {
    expect(messages(check(diff([payee()]), 'nonsense.ydiff'))).toMatch(/file name/);
    expect(messages(check(diff([payee()], { endVersion: 'A-5,B-2' })))).toMatch(/endVersion/);
    expect(messages(check(diff([payee()], { startVersion: 'A-4,B-0' })))).toMatch(/startVersion/);
    expect(messages(check(diff([payee()], { dataVersion: '4.3' })))).toMatch(/dataVersion/);
    expect(messages(check(diff([payee()], { deviceGUID: 'OTHER' })))).toMatch(/deviceGUID/);
    expect(messages(check(diff([payee()], { shortDeviceId: 'A' })))).toMatch(/shortDeviceId/);
    expect(messages(check(diff([payee()], { extra: 1 })))).toMatch(/unknown top-level key/);
    expect(messages(check(diff([payee({ entityVersion: 'A-5' })])))).toMatch(/not by the writer/);
    expect(messages(check(diff([payee({ entityVersion: 'B-2' })])))).toMatch(/outside this diff's range/);
    expect(messages(check(diff([payee(), payee()])))).toMatch(/listed twice/);
    const { isTombstone: _t, ...noTombstone } = payee();
    expect(messages(check(diff([noTombstone])))).toMatch(/missing "isTombstone"/);
    expect(kinds(check('{ truncated'))).toEqual(['unreadable']);
    // JavaScript's Date.toString(), which Dollar Duty used to write; desktop writes ActionScript's.
    expect(
      messages(check(diff([payee()], { publishTime: 'Sun Oct 18 2026 16:58:44 GMT+0530 (India Standard Time)' }))),
    ).toMatch(/publishTime/);
    expect(messages(check(diff([payee()], { publishTime: null })))).toMatch(/publishTime/);
  });

  it("refuses a device file claiming a data version newer than desktop's", () => {
    expect(checkDeviceFile('B.ydevice', device({ highestDataVersionImported: null }), null)).toEqual([]);
    expect(messages(checkDeviceFile('B.ydevice', device({ highestDataVersionImported: '4.3' }), null))).toMatch(
      /highestDataVersionImported/,
    );
  });

  it("refuses a diff that does not move the writer's counter", () => {
    const same = 'A-5,B-1_B-1.ydiff';
    expect(messages(check(diff([], { startVersion: 'A-5,B-1', endVersion: 'A-5,B-1' }), same))).toMatch(
      /does not advance/,
    );
  });
});

describe('write allowlist', () => {
  const setup = (opts: { own?: { deviceGUID: string; shortDeviceId?: string } } = {}) => {
    const inner = new MemoryIO();
    inner.files.set(`${DATA}/devices/A.ydevice`, 'desktop device file');
    inner.files.set(`${DATA}/GUID-A/Budget.yfull`, 'desktop snapshot');
    inner.files.set(`${DATA}/GUID-A/A-4_A-5.ydiff`, 'desktop diff');
    inner.files.set('/b.ynab4/Budget.ymeta', 'meta');
    return { inner, io: new ValidatingIO(inner, { shapes: null, unverified: 'fail', ...opts }) };
  };
  const refused = (p: Promise<unknown>) => expect(p).rejects.toBeInstanceOf(ProtocolViolation);

  it('lets a phone register, publish a diff and update its device file', async () => {
    const { inner, io } = setup();
    await io.read(`${DATA}/GUID-A/A-4_A-5.ydiff`);
    await io.create(`${DATA}/devices/B.ydevice`, device());
    await io.create(`${DATA}/${GUID}/${name}`, diff([payee()]));
    await io.write(`${DATA}/devices/B.ydevice`, device({ knowledge: 'A-5,B-2' }));
    expect(io.writes.map((w) => w.op)).toEqual(['create', 'create', 'write']);
    expect(io.own).toEqual(phone);
    assertOnlyOwnFilesChanged(
      new Map([...inner.snapshot()].filter(([k]) => !k.includes(GUID) && !k.includes('B.ydevice'))),
      inner.snapshot(),
      phone,
    );
  });

  it('refuses a device file claiming an imported data version when nothing was imported', async () => {
    const { inner, io } = setup();
    await io.read(`${DATA}/GUID-A/Budget.yfull`);
    await expect(io.create(`${DATA}/devices/B.ydevice`, device())).rejects.toThrow(
      /highestDataVersionImported.*without importing/,
    );
    await io.create(`${DATA}/devices/B.ydevice`, device({ highestDataVersionImported: null }));
    await expect(io.write(`${DATA}/devices/B.ydevice`, device())).rejects.toThrow(
      /highestDataVersionImported.*without importing/,
    );
    // Carried over from its own earlier device file is fine; so is a claim after reading another device's diff.
    inner.files.set(`${DATA}/devices/B.ydevice`, device());
    await io.write(`${DATA}/devices/B.ydevice`, device({ knowledge: 'A-5,B-2' }));
    const fresh = setup();
    await fresh.io.read(`${DATA}/GUID-A/A-4_A-5.ydiff`);
    await fresh.io.create(`${DATA}/devices/B.ydevice`, device());
    // Its own diff, taken in again over an older full file, counts as well.
    const alone = setup({ own: phone });
    alone.inner.files.set(`${DATA}/devices/B.ydevice`, device({ highestDataVersionImported: null }));
    alone.inner.files.set(`${DATA}/${GUID}/A-5,B-0_B-1.ydiff`, '{}');
    await alone.io.read(`${DATA}/${GUID}/A-5,B-0_B-1.ydiff`);
    await alone.io.write(`${DATA}/devices/B.ydevice`, device({ knowledge: 'A-5,B-2' }));
  });

  it('refuses Budget.ymeta, Budget.yfull, settings and any other file', async () => {
    const { io } = setup({ own: phone });
    await refused(io.write('/b.ynab4/Budget.ymeta', '{}'));
    await refused(io.write(`${DATA}/GUID-A/Budget.yfull`, '{}'));
    await refused(io.create(`${DATA}/${GUID}/Budget.yfull`, '{}'));
    await refused(io.create(`${DATA}/${GUID}/budgetSettings.ybsettings`, '{}'));
  });

  it("refuses another device's files", async () => {
    const { io } = setup({ own: phone });
    await refused(io.write(`${DATA}/devices/A.ydevice`, device({ shortDeviceId: 'A', deviceGUID: 'GUID-A' })));
    await refused(io.write(`${DATA}/devices/A.ydevice`, device())); // claims to be this phone, in A's file
    await refused(io.create(`${DATA}/GUID-A/${name}`, diff([payee()])));
    await refused(io.create(`${DATA}/devices/C.ydevice`, device({ shortDeviceId: 'C' }))); // a second letter
  });

  it('refuses a device file with a name of more than one letter', async () => {
    const { io } = setup({ own: phone });
    await refused(io.create(`${DATA}/devices/BB.ydevice`, device({ shortDeviceId: 'BB' })));
  });

  it('refuses to replace an existing device file that is not its own, even with matching content', async () => {
    const { inner, io } = setup({ own: phone });
    inner.files.set(`${DATA}/devices/B.ydevice`, device({ deviceGUID: 'SOMEONE-ELSE' }));
    await refused(io.write(`${DATA}/devices/B.ydevice`, device()));
  });

  it('writes diffs once: no overwrite, and none before the device has registered', async () => {
    const { io } = setup({ own: phone });
    await refused(io.write(`${DATA}/${GUID}/${name}`, diff([payee()])));
    const stranger = setup();
    await refused(stranger.io.create(`${DATA}/${GUID}/${name}`, diff([payee()])));
  });

  it('checks what it lets through: a bad shape or a bad device file is refused', async () => {
    const { io } = setup({ own: phone });
    const strict = new ValidatingIO(io, { shapes: await fixtureShapes(), own: phone, unverified: 'fail' });
    await refused(strict.create(`${DATA}/${GUID}/${name}`, diff([payee({ colour: 'red' })])));
    await refused(strict.write(`${DATA}/devices/B.ydevice`, device({ extra: 1 })));
    await refused(strict.write(`${DATA}/devices/B.ydevice`, 'not json'));
    // An entity type the oracle has never seen is a failure unless the caller collects it.
    await refused(
      strict.create(`${DATA}/${GUID}/${name}`, diff([{ ...payee(), entityType: 'monthlyCategoryBudget' }])),
    );
    const lenient = new ValidatingIO(new MemoryIO(), {
      shapes: await fixtureShapes(),
      own: phone,
      unverified: 'collect',
    });
    await lenient.create(`${DATA}/${GUID}/${name}`, diff([{ ...payee(), entityType: 'monthlyCategoryBudget' }]));
    expect(lenient.unverifiedKeys()).toEqual(['monthlyCategoryBudget']);
  });

  it('does not pass a refused write on to the store', async () => {
    const { inner, io } = setup({ own: phone });
    await refused(io.write('/b.ynab4/Budget.ymeta', 'changed'));
    expect(inner.files.get('/b.ynab4/Budget.ymeta')).toBe('meta');
  });
});

describe('folder comparison', () => {
  const before = new Map([
    ['/d/devices/A.ydevice', 'a'],
    ['/d/GUID-A/x.ydiff', 'x'],
    ['/d/devices/B.ydevice', 'b1'],
  ]);
  const own = { deviceGUID: GUID, shortDeviceId: 'B' };

  it("allows this device's device file and new diffs", () => {
    const after = new Map(before).set('/d/devices/B.ydevice', 'b2').set(`/d/${GUID}/new.ydiff`, 'n');
    expect(() => assertOnlyOwnFilesChanged(before, after, own)).not.toThrow();
  });

  it("refuses a delete, a change to another device's file, and a stray new file", () => {
    const deleted = new Map(before);
    deleted.delete('/d/GUID-A/x.ydiff');
    expect(() => assertOnlyOwnFilesChanged(before, deleted, own)).toThrow(/was deleted/);
    expect(() => assertOnlyOwnFilesChanged(before, new Map(before).set('/d/devices/A.ydevice', 'a2'), own)).toThrow(
      /was changed/,
    );
    expect(() => assertOnlyOwnFilesChanged(before, new Map(before).set('/d/Budget.yfull', 'y'), own)).toThrow(
      /was created/,
    );
    expect(() =>
      assertOnlyOwnFilesChanged(before, new Map(before).set(`/d/${GUID}/old.ydiff`, 'n'), own),
    ).not.toThrow();
  });

  it('refuses a diff of its own being rewritten', () => {
    const had = new Map(before).set(`/d/${GUID}/old.ydiff`, 'n');
    expect(() => assertOnlyOwnFilesChanged(had, new Map(had).set(`/d/${GUID}/old.ydiff`, 'm'), own)).toThrow(
      /was changed/,
    );
  });
});

describe('which devices the history check judges', () => {
  // Device files as each writer stamps them, from real budgets in the corpus.
  const desktop = {
    deviceType: 'Desktop (AIR), OS:Mac OS 26.5.1',
    YNABVersion: 'Desktop version: YNAB 4 v4.3.855 (com.ynab.YNAB4.LiveCaptive), AIR Version: 51.3.1.2',
  };
  const ourDevice = { deviceType: 'Web', YNABVersion: 'Dollar Duty', clientId: 'bb4afeb9-33c5-4050-8119-719b50ce7e3e' };
  // Written before the clientId: the name alone does not make a device Dollar Duty's.
  const named = { deviceType: 'Web', YNABVersion: 'Dollar Duty' };
  const ynabIos = { deviceType: 'iPhone', YNABVersion: 'iOS 3.4.3 (263)' };
  const prototype = { deviceType: 'Web', YNABVersion: 'YNAB4 Mobile Web' };
  it('judges only Dollar Duty devices; desktop, YNAB phone apps and the prototype are not its files', () => {
    expect([desktop, ourDevice, ynabIos, prototype, named].map((d) => isDollarDutyDevice(d as never))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    expect([desktop, ourDevice, ynabIos, prototype].map((d) => isDesktopDevice(d as never))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});
