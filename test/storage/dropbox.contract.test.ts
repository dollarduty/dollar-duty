// The storage contract, run on the real Dropbox client (src/adapters/dropbox) over the fake Dropbox's HTTP API
// (test/support/fake-dropbox.ts). The client is the one the phone and the command line use, so what passes here is what
// Dropbox itself promises: listing, downloading with a revision, uploading, and "add" refusing a file that is already there.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDropbox, memoryKept, TOKEN_KEY } from '../../src/adapters/dropbox';
import { memoryKeyValue } from '../../src/engine/kv';
import { FAKE_TOKEN, fakeDropbox } from '../support/fake-dropbox';
import { storageContract } from '../support/storage-contract';

storageContract('Dropbox', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dollar-duty-dropbox-contract-'));
  // The token the fake accepts, in the key-value store a host would keep it in (test/cli/status.test.ts plants the same one
  // in a state file).
  const tokens = memoryKeyValue({ [TOKEN_KEY]: JSON.stringify(FAKE_TOKEN) });
  const io = createDropbox(tokens).folder({ store: memoryKept(), fetch: fakeDropbox(root).fetch });
  return { io, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
});
