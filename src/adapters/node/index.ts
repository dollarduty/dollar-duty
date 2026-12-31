// What the command line gives the app: the budget's environment wired to a state file, a lock file and Dropbox, with no
// browser. It is the second host of the app, beside src/adapters/browser, and the composition root (src/cli/main.ts) makes the
// budget from it through createBudgets. The budget is reached through the same Dropbox client the phone uses (src/adapters/dropbox),
// so the two are refused alike by Dropbox when they would overwrite each other, or, when the caller gives a folder, through the
// local folder storage (src/adapters/local) with no Dropbox at all, or through an assistant's connector (src/adapters/connector). The state file keeps the phone's keys and the Dropbox token
// between runs, so the device registered in a budget stays the same device on the next run.
import './older-node';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { budgetKeys, type Env, type Journal, phoneChoices } from '../../engine/budget/session';
import type { KeyValue } from '../../engine/kv';
import type { Entity } from '../../engine/sync';
import { connectorFolder } from '../connector';
import { createDropbox, type Dropbox, type Fetch, memoryKept } from '../dropbox';
import { localFolder } from '../local';

/** The name this command line is listed under in YNAB 4's Devices, unless the caller gives another. */
export const CLI_DEVICE_NAME = 'Dollar Duty command line';

export interface NodeOptions {
  /** The state file: the phone's keys, as JSON. Created on first use; kept between runs. */
  state: string;
  /** A budget folder on this computer to use instead of Dropbox; without it, the budget is in Dropbox. */
  folder?: string;
  /** An assistant's Dropbox connector to reach the budget through, when there is no folder; and where it keeps copies. */
  connector?: { program: string; copies: string };
  /** Where the sync takes its lock while it runs: a file next to the state file by default. */
  lock?: string;
  /** Name written to this device's .ydevice file (friendlyName). */
  deviceName?: string;
  /** Dropbox's network, for tests. */
  fetch?: Fetch;
}

/** The command line as a host: the budget's Env, and the Dropbox it reaches the budget through (to sign in and out). */
export interface NodeHost {
  env: Env;
  dropbox: Dropbox;
}

/**
 * The phone's keys and the Dropbox token in a JSON file, readable only by this user. Each write replaces the file as a
 * whole, so a write has landed when it returns and a crash never leaves half a file. A file that cannot be read is an error, not an empty phone: overwriting it would forget
 * which device this is.
 */
function stateKeyValue(file: string): KeyValue {
  let kept = new Map<string, string>(
    existsSync(file) ? Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : [],
  );
  /** Keeps `next` once the file has it: a write that failed must not go up with the next sync. */
  const save = (next: Map<string, string>) => {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(next)), { mode: 0o600 });
    renameSync(tmp, file);
    kept = next;
  };
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => save(new Map(kept).set(key, value)),
    removeItem: (key) => {
      const next = new Map(kept);
      next.delete(key);
      save(next);
    },
  };
}

/** The Env for this command line, and its Dropbox. Nothing is built until the app is made from it. */
export function createNodeEnv(options: NodeOptions): NodeHost {
  const state = stateKeyValue(options.state);
  const journal: Journal = { ...state, onOtherTab: () => undefined };
  // The name is kept only until the person chooses another; setDeviceName is the one place that changes it.
  const key = budgetKeys();
  if (!state.getItem(key.choices))
    phoneChoices(journal, key.choices).set({ deviceName: options.deviceName ?? CLI_DEVICE_NAME });
  const lock = options.lock ?? `${options.state}.lock`;
  const snapshot = new Map<string, Entity[]>();
  // One state file, read once: the token and the journal must be written through the same copy of it.
  const dropbox = createDropbox(state);
  // One sync at a time across command lines on this Mac. A second one is refused rather than queued: a run that finds
  // the lock held says so and exits, and the person runs it again.
  const locked = async <T>(fn: () => Promise<T>): Promise<T> => {
    let fd: number;
    try {
      fd = openSync(lock, 'wx');
    } catch {
      throw new Error(
        `Another Dollar Duty command is syncing (${lock} is held). Run it again when it finishes; if it is left from a crash, delete that file.`,
      );
    }
    try {
      return await fn();
    } finally {
      closeSync(fd);
      rmSync(lock, { force: true });
    }
  };
  let turn: Promise<unknown> = Promise.resolve();
  const env: Env = {
    journal,
    snapshot: {
      load: async (path) => snapshot.get(path) ?? null,
      save: async (path, entities) => void snapshot.set(path, entities),
    },
    // With a folder the budget is on this disk, and with a connector the assistant's host signs in: neither uses a token.
    folder:
      options.folder !== undefined
        ? localFolder(options.folder)
        : options.connector
          ? connectorFolder(options.connector)
          : dropbox.folder({ store: memoryKept(), fetch: options.fetch }),
    // In turn within this command, as Env promises: making the budgets starts a sync of the one in use, and an import or
    // a new budget asked for meanwhile waits for it.
    exclusive: (fn) => {
      const mine = turn.then(() => locked(fn));
      turn = mine.catch(() => undefined);
      return mine;
    },
    clock: Date.now,
    newId: () => crypto.randomUUID().toUpperCase(),
    durable: () => undefined,
    network: { online: () => true, onWake: () => undefined },
  };
  return { env, dropbox };
}
