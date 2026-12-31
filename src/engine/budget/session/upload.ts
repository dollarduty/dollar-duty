// One sync of a budget: it takes the sync lock, sends what waits on the phone, and leaves the budget's status saying how it
// went. A sign-out during it stops it, and what it would have written back is not written.
import { OlderFolderError } from '../../sync';
import type { Env, Receipt } from './types';
import type { budgetKeys } from './journal';
import { problemOf } from './problem';
import { backUp, send, type SendPorts } from './send';
import type { createStatuses } from './statuses';

/** What a sync needs of the session: the phone, the budget's keys, its statuses, the sign-out count, and how to tell its watchers. */
export interface UploadDeps {
  env: Env;
  key: ReturnType<typeof budgetKeys>;
  statuses: ReturnType<typeof createStatuses>;
  /** How often this tab signed out: a sync that started before one writes nothing back. */
  generation: () => number;
  emit: (budget: string, told?: Receipt[]) => void;
  sendPorts: SendPorts;
}

/** A sync stopped because the person signed out meanwhile. */
class SignedOutError extends Error {}

/**
 * Sends what waits in `at` and says how it went; the watchers of `at` are told, with the receipts of the sync. False when
 * the folder is older than what this device already sent: nothing else is to be read from it or written to it either.
 */
export async function upload(
  at: string,
  { env, key, statuses, generation, emit, sendPorts }: UploadDeps,
): Promise<boolean> {
  if (!env.network.online()) {
    statuses.set(at, { kind: 'error', problem: { kind: 'offline' } });
    return true;
  }
  // Signing out (here, or in another tab, which removes the record) ends this sync's right to write on the phone:
  // what it would write back is what the person chose to drop. Taken as the sync is asked for, not when it gets
  // the lock.
  const started = generation();
  const hadRecord = env.journal.getItem(key.phone(at)) !== null;
  const stillSignedIn = () => {
    if (generation() !== started || (hadRecord && env.journal.getItem(key.phone(at)) === null))
      throw new SignedOutError();
  };
  statuses.set(at, { kind: 'syncing', problem: null });
  let received: Receipt[] = [];
  let current = true;
  try {
    const done = await env.exclusive(
      () => send(at, stillSignedIn, sendPorts),
      () => statuses.set(at, { kind: 'waiting', problem: { kind: 'other-tab' } }),
    );
    received = done.receipts;
    // Not awaited: the backup takes its own turn with the lock, so the sync is done (and the next one may queue) at once.
    const { sent } = done;
    if (sent) void env.exclusive(() => backUp(env.folder, at, sent, env.clock())).catch(() => undefined);
    statuses.set(
      at,
      done.drained ? { kind: 'ok', problem: null } : { kind: 'error', problem: { kind: 'still-waiting' } },
    );
  } catch (e) {
    current = !(e instanceof OlderFolderError);
    if (e instanceof SignedOutError) statuses.delete(at);
    else statuses.set(at, { kind: 'error', problem: problemOf(e, env.network.online()) });
  }
  emit(at, received);
  return current;
}
