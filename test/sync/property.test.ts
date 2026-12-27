// Property-based tests: random multi-device edit histories over a faulty Dropbox. After every file is delivered
// intact and every device has synced, two replicas must agree, and every device knows exactly what was published.
// Two more properties document what desktop's rules do not give: three replicas agreeing, and deletes that stick.

import { runs } from '../support/runs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type Fault, Sim } from './sim';

const DEVICES = ['A', 'B', 'C'];
const ENTITIES = ['t1', 't2'];

const actionOn = (devices: string[]) =>
  fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        t: fc.constant('edit' as const),
        d: fc.constantFrom(...devices),
        e: fc.constantFrom(...ENTITIES),
        f: fc.constantFrom('f1' as const, 'f2' as const),
        v: fc.integer({ min: 1, max: 9 }),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        t: fc.constant('delete' as const),
        d: fc.constantFrom(...devices),
        e: fc.constantFrom(...ENTITIES),
      }),
    },
    { weight: 3, arbitrary: fc.record({ t: fc.constant('publish' as const), d: fc.constantFrom(...devices) }) },
    {
      weight: 4,
      arbitrary: fc.record({
        t: fc.constant('deliver' as const),
        d: fc.constantFrom(...devices),
        i: fc.nat(40),
        fault: fc.constantFrom<Fault>('none', 'none', 'truncate', 'duplicate'),
      }),
    },
    { weight: 3, arbitrary: fc.record({ t: fc.constant('sync' as const), d: fc.constantFrom(...devices) }) },
  );

// biome-ignore lint/suspicious/noExplicitAny: fast-check commands of every shape
async function run(actions: any[], devices = DEVICES) {
  const sim = new Sim(devices, ENTITIES);
  for (const a of actions) {
    if (a.t === 'edit') sim.edit(a.d, a.e, a.f, a.v);
    else if (a.t === 'delete') sim.delete(a.d, a.e);
    else if (a.t === 'publish') sim.publish(a.d);
    else if (a.t === 'deliver') sim.deliver(a.d, a.i, a.fault);
    else await sim.sync(a.d);
  }
  await sim.quiesce();
  return sim;
}

/** Deletes some device still shows alive, with no edit of that entity having seen the delete. */
function undoneDeletes(sim: Sim) {
  return sim.ghosts.filter((del) => {
    if (del.kind !== 'delete') return false;
    const revivedByLaterEdit = sim.ghosts.some(
      (g) => g.kind === 'edit' && g.entityId === del.entityId && g.knowledge.get(del.device) >= del.counter,
    );
    return !revivedByLaterEdit && DEVICES.some((d) => !sim.entity(d, del.entityId)?.isTombstone);
  });
}

/** The shrunk three-device history that breaks `holds`; fails the test if the run finds none. */
async function witness(holds: (sim: Sim) => boolean, params: { numRuns: number; seed: number }) {
  const arb = fc.array(actionOn(DEVICES), { minLength: 10, maxLength: 80, size: 'max' });
  const result = await fc.check(
    fc.asyncProperty(arb, async (actions) => holds(await run(actions))),
    params,
  );
  expect(result.failed, 'desktop rules should have produced a counterexample').toBe(true);
  return result.counterexample![0];
}

describe('random multi-device histories', { timeout: 120_000 }, () => {
  // Two devices, as spec/YnabSync.tla checks it (MC_converge2.cfg: Converged with Dev = {A, B}).
  it('two replicas converge to the same values and knowledge', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(actionOn(['A', 'B']), { minLength: 10, maxLength: 80, size: 'max' }),
        async (actions) => {
          const sim = await run(actions, ['A', 'B']);
          expect(sim.state('A')).toBe(sim.state('B'));
          expect(sim.knowledge('A').toString()).toBe(sim.knowledge('B').toString());
        },
      ),
      { numRuns: runs(3000), seed: 20261016 },
    );
  });

  // Desktop's rules break this with three: a delete meeting concurrent edits and resolved conflicts can leave one device
  // apart for good (a model checker found it). Each device reads the files it has in desktop's order.
  // The witness must find its counterexample, which a short run can miss, so it keeps the full count; then that history
  // is replayed and must show this divergence and no other, so a crash or an unrelated regression fails the test.
  it('three replicas can diverge, only by one device keeping a delete the others lost', async () => {
    const actions = await witness((sim) => new Set(DEVICES.map((d) => sim.state(d))).size === 1, {
      numRuns: 3000,
      seed: 20261016,
    });
    const sim = await run(actions);
    const states = DEVICES.map((d) => sim.state(d));
    const apart = DEVICES.filter((_, i) => states.filter((s) => s === states[i]).length === 1);
    expect(apart).toEqual(['A']);
    const rest = DEVICES.filter((d) => d !== 'A');
    // What the person sees of an entity, as Sim.state compares it; versions may differ where the values agree.
    const seen = (d: string, id: string) => {
      const e = sim.entity(d, id);
      return JSON.stringify([Boolean(e?.isTombstone), e?.f1 ?? 0, e?.f2 ?? 0]);
    };
    const differ = ENTITIES.filter((id) => seen('A', id) !== seen(rest[0], id));
    expect(differ).toEqual(['t2']);
    expect(sim.entity('A', 't2')?.isTombstone).toBe(true);
    for (const d of rest) expect(sim.entity(d, 't2')?.isTombstone).toBeFalsy();
    expect(sim.ghosts.some((g) => g.kind === 'delete' && g.entityId === 't2')).toBe(true);
  });

  // Desktop's both-resolved rule can undo a delete (a model checker found it). Same witness-then-replay shape.
  it('a delete can be undone by an edit that had not seen it, the same way on every device', async () => {
    const actions = await witness((sim) => undoneDeletes(sim).length === 0, { numRuns: 5000, seed: 7 });
    const sim = await run(actions);
    const undone = undoneDeletes(sim);
    expect(undone.map((g) => [g.device, g.entityId])).toEqual([['C', 't2']]);
    // The undo is not a divergence: every device brought t2 back, with the concurrent edit's value.
    expect(new Set(DEVICES.map((d) => sim.state(d))).size).toBe(1);
    for (const d of DEVICES) expect(sim.entity(d, 't2')).toMatchObject({ f1: 1 });
  });

  it('every device ends up with exactly the set of published changes in its knowledge', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(actionOn(DEVICES), { minLength: 10, maxLength: 80, size: 'max' }), async (actions) => {
        const sim = await run(actions);
        for (const d of DEVICES) {
          for (const x of DEVICES) expect(sim.knowledge(d).get(x)).toBe(sim.devices.get(x)!.published);
        }
      }),
      { numRuns: runs(200), seed: 99 },
    );
  });

  it('documents desktop semantics: a concurrent edit of another field can be lost (challenge 1)', async () => {
    // A edits f1 while B edits f2 of the same entity, neither having seen the other.
    const sim = new Sim(['A', 'B'], ['t1']);
    sim.edit('A', 't1', 'f1', 5);
    sim.edit('B', 't1', 'f2', 7);
    sim.publish('A');
    sim.publish('B');
    await sim.quiesce();
    const e = sim.entity('B', 't1')!;
    // Device order decides: A's whole entity wins, B's f2 edit is gone on every device.
    expect([e.f1, e.f2]).toEqual([5, 0]);
    expect(sim.state('A')).toBe(sim.state('B'));
  });
});
