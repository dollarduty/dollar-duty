// A payee a step creates gets the same id on the screens and in the upload, whatever the budget holds. A
// step's payee id is worked out from the step's seed, so it cannot differ between the fold and the upload.
import { describe, expect, it } from 'vitest';
import { context, idFromSeed } from '../../src/engine/budget/changes/records';
import { Replica, type Entity } from '../../src/engine/sync';

const SEED = 'payee/ACT1/do/';

/** A budget where a payee has the id this step's seed would give, and it is not there any more: the desktop deleted it. */
function withDeletedPayee(): Replica {
  const deleted: Entity = {
    entityId: idFromSeed(SEED),
    entityType: 'payee',
    name: 'Old shop',
    isTombstone: true,
  } as Entity;
  return new Replica({ device: 'phone' }, new Map([[deleted.entityId, deleted]]));
}

describe('the id of a payee a step creates', () => {
  it('is the same every time the same step is applied to the same budget', () => {
    const ids = [1, 2].map(() => {
      const replica = withDeletedPayee();
      return context(replica, SEED).payee({ id: null, name: 'Bakery' }, null);
    });
    expect(ids[0]).toBe(ids[1]);
  });

  it('is not the id of the deleted payee, and is taken from the seed', () => {
    const replica = withDeletedPayee();
    const id = context(replica, SEED).payee({ id: null, name: 'Bakery' }, null)!;
    expect(id).not.toBe(idFromSeed(SEED));
    expect(replica.entities.get(id)?.name).toBe('Bakery');
  });
});
