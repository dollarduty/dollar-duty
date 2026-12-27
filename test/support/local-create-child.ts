// One writer of the cross-process `create` race in test/storage/local.contract.test.ts. It makes the same paths another
// writer makes at the same moment, each with its own name in the content, and writes down which ones it won. Promises in
// one process cannot really race on link(); two processes can. The test runs it through vite-node, so it imports the
// adapter exactly as the app does.
import { writeFileSync } from 'node:fs';
import { localFolder } from '../../src/adapters/local';

/** Where the folder, this writer's name, how many paths to race on, and where to report are, all from the environment. */
const root = process.env.DOLLAR_DUTY_CREATE_ROOT;
const writer = process.env.DOLLAR_DUTY_CREATE_WRITER;
const count = Number(process.env.DOLLAR_DUTY_CREATE_COUNT);
const result = process.env.DOLLAR_DUTY_CREATE_RESULT;
if (!root || !writer || !result || !Number.isInteger(count)) {
  throw new Error('the create race writer needs DOLLAR_DUTY_CREATE_ROOT, _WRITER, _COUNT and _RESULT');
}

const io = localFolder(root);
const paths = Array.from({ length: count }, (_, i) => `/YNAB/Race~1.ynab4/data1~X/devices/${i}.ydevice`);

// Both writers wait for the parent's go, so every path is raced on rather than created before the other side asks.
process.send?.('ready');
setTimeout(() => {
  console.error('the create race writer was never told to start');
  process.exit(4);
}, 30_000).unref();
await new Promise<void>((done) => process.once('message', () => done()));

const settled = await Promise.allSettled(paths.map((path, i) => io.create(path, `${writer}:${i}`)));
const won = settled.flatMap((r, i) => (r.status === 'fulfilled' ? [i] : []));
const failed = settled.flatMap((r, i) =>
  r.status === 'rejected' ? [{ i, kind: (r.reason as { kind?: string } | undefined)?.kind }] : [],
);
writeFileSync(result, JSON.stringify({ won, failed }));
