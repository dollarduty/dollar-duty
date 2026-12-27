// A cut-off upload is not judged "arrived" because the next load spent the phone's counter settling a conflict.
import { expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { exchange, type MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { desktopVersion, sampleBudget } from '../support/sample-budget';
import { FlakyIO } from '../sync/sim';

it('a change cut off before its diff went up is still sent after the next load resolves a conflict', async () => {
  const io = sampleBudget();
  const flaky = new FlakyIO(io);
  const origin = new Origin(flaky as unknown as MemoryIO);
  const budget = createBudget(origin.tab());
  budget.open(BUDGET);
  await budget.sync();
  budget.change({ edit: 'T2', set: { memo: 'phone' } });
  flaky.cutNext((p) => p.endsWith('.ydiff') && !p.startsWith(DESKTOP), 'before');
  await budget.sync();
  expect(budget.view().status).toMatchObject({ kind: 'error' });
  // Device C edits T1 knowing desktop's current state; desktop A edits T1 concurrently (not knowing C).
  await exchange(
    io,
    BUDGET,
    { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'C' },
    (r) => r.write('T1', { memo: 'from C' }),
    Date.now,
  );
  const t1 = (await openFolder(io, BUDGET, { as: 'desktop' })).entities.get('T1')!;
  const v = desktopVersion();
  io.files.set(
    `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
    JSON.stringify({
      shortDeviceId: 'A',
      startVersion: `A-${v}`,
      endVersion: `A-${v + 1}`,
      items: [{ ...t1, memo: 'from A', entityVersion: `A-${v + 1}` }],
    }),
  );
  await budget.sync();
  const onDesktop = (await openFolder(io, BUDGET, { as: 'desktop' })).entities;
  expect(onDesktop.get('T2')!.memo).toBe('phone');
});
