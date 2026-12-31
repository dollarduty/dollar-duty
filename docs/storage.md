# A budget folder's storage

A budget is a folder of files that YNAB 4 desktop reads and writes: `Budget.ymeta`, each device's `.ydevice`, the diffs in
each device's folder, the backups. Dollar Duty is a second device of that folder, so everything it does has to look to desktop
like one more device — and the desktop copy is the product, so a storage that quietly loses or overwrites a file is worse
than no second storage at all.

Dollar Duty never touches those files directly. It goes through one storage behind the `BrowseIO` port in
`src/engine/sync/io.ts`; the sync, the budget and the screens above it know nothing about which storage that is. This page
says what a storage has to promise, which ones exist, and how to add another.

**The promises are tests, not prose.** `test/support/storage-contract.ts` states each one as an `it`, and every storage
runs it. If this page and that file disagree, the file is right.

## What a storage must promise

Each of these is a doc comment in `src/engine/sync/io.ts` and a test in the contract suite.

- **`list` and `entries`.** A folder that is not there is `[]`, never a failure: half the paths the sync asks about belong
  to devices that have not registered yet. `list` gives names directly inside a folder — files and folders both, nothing
  deeper. `entries` gives the same entries with `folder` set, and for a file a `modified` as ISO 8601; a folder has none.
- **`read`.** Exactly the text that was written, byte for byte as UTF-8: a `₹`, an emoji, and the empty string all come
  back as they went in. A missing file rejects.
- **`write`.** Replaces a file as a whole, and makes the parent folders it needs. "As a whole" is a promise to readers: a
  device file is overwritten on every sync (`publish.ts`), and another device must never read half of one. The storage does
  not append, and does not leave a tail of a longer file behind a shorter one.
- **`create`.** Creates a file that must not be there yet, and rejects if it is. The check and the write are **one step in
  the storage itself**: two devices creating the same path at the same moment must not both succeed. This is the promise the
  rest of the sync rests on — a device registers its letter with `create` (`exchange.ts`), and publishes a diff with
  `create` so a diff written by another device is never overwritten (`publish.ts`). A `create` built from "check, then
  write" passes every test except the race and loses a budget eventually; the contract's race test is there to catch it.
- **`readBytes` and `createBytes`.** The same for bytes, for the files that are not text — a `.y4backup` is a zip. Arbitrary
  bytes come back unchanged, and `createBytes` refuses an existing file exactly as `create` does.
- **`remove`.** Deletes a file; a file already gone is no error, because desktop deletes old backups and Dollar Duty may race it.
- **Paths.** Every path is absolute inside the folder and built with `join()` — `/YNAB/Budget~1234.ynab4/data1~X/devices/A.ydevice`.
  The storage decides what that means on its own platform; nothing above the port builds a path any other way.
- **Failures.** A refusal is a `StoreFailure` with one of four kinds — `signed-out`, `conflict`, `no-space`, `transport` —
  or any other error. The kind only changes the words the person reads; every caller treats a failure the same way. An
  existing file refused by `create` is `conflict`, because that is what Dropbox's client throws.

Nothing else is promised: not the order of `list`, not a folder's own `modified`, not locking between devices, not a cache.
Where a storage keeps a cache (Dropbox's downloaded files) it is that storage's business, and it may be wrong as long as a
read is still right.

## The four storages

| Storage | Where | Who uses it | `write` | `create` |
|---|---|---|---|---|
| Dropbox | `src/adapters/dropbox` | the phone (`src/adapters/browser`) and the command line | an overwriting upload | an upload in Dropbox's `add` mode, which Dropbox refuses with `409 path/conflict/file` |
| a folder on this computer | `src/adapters/local` | the command line, after `setup --folder`, or with `--folder <dir>` | a temp file beside the target, synced and renamed over it | a temp file beside the target, synced and hard-linked to its name; `link` fails with `EEXIST` if the name is taken |
| the self-hosted server | `server/` and `src/adapters/browser/server.ts` | the phone and the desktop, in a build it serves (`docs/self-hosting.md`) | the local folder's, asked for over HTTP | the local folder's: one server process is every device's way to the folder, so its file system decides |
| an assistant's Dropbox connector | `src/adapters/connector` | the command line, after `setup --connector` | an overwriting upload by the connector's program | an upload under a temp name beside the target, then a move with `autorename: false`, which Dropbox refuses when the name is taken |

All are held to the contract in this repository: `test/storage/dropbox.contract.test.ts` runs it through the real Dropbox
client, with `test/support/fake-dropbox.ts` answering that client's HTTP requests from a temp folder, so no network is
needed. `test/storage/local.contract.test.ts` runs it on a real temp folder, and adds what only a folder can be held to: its
temp files stay out of listings, a path that climbs out of the folder is refused, no temp file is left behind, and two
**processes** creating the same 50 paths — not two promises, which cannot really race on `link` — get exactly one winner
each.

The command line signs in to Dropbox unless told otherwise, and that is the recommended way. `setup --folder [<dir>]`
(without `<dir>`, the folder the Dropbox desktop app reports) makes it remember a folder in `settings.json`, beside its
state file, until a `sign-in`. A folder that is not there is refused, never made.

## `create`'s guarantee holds on one machine only

A folder on this computer is often a folder another machine also has: Dropbox's desktop client, iCloud Drive or Syncthing
copies it between machines. Then each machine's file system serialises only its own writers. Two devices on two machines can
each create the same path, because the file the other created has not arrived yet, and the sync tool keeps both as a second
file under a name of its own — `C (conflicted copy).ydevice`, or similar. Neither YNAB 4 desktop nor Dollar Duty reads that
copy as a device (`folder-state.ts` only reads `X.ydevice` with a one-character letter), so one device's letter is not seen
and it registers again under the next free letter the next time it syncs.

Desktop YNAB 4 has the same exposure when its budget lives in one of those folders. This is not fixed, and this storage does
not try to: closing it would need a compare-and-swap the file system does not have. What it means for a person is that the
folder should have finished syncing before a new device is added on another machine, and that a letter spent twice in a
conflicted copy is cleaned up by compacting the budget in YNAB 4 on the computer. The storage that does keep the guarantee
across machines is Dropbox, because Dropbox's own server does the `add`. The
self-hosted server keeps it too, among the devices that go through it.

## An assistant's connector

Some assistants run on a computer that can't sign in to Dropbox, but have a Dropbox connector: a program whose sign-in only
their host holds. Muse's was tried on 2026-12-31: two moves to one name at the same moment, 20 times, had one winner each
time. The loser hears `to/conflict` or `from_write/conflict`, and only from `check_job_status`: the program itself says it
succeeded. A move with no answer in time is a failure, though the file may be there, as with any dropped connection.

A call takes about a second and a half, so a budget's folder is listed whole in one, and asked for again after
any write of its own, and after five seconds. Downloads are kept beside the state file under the id, time
and size Dropbox lists, but not when the file changed within the last minute: Dropbox's times are to the second.
`test/support/fake-connector.ts` says which of its answers were seen and which are assumed.

## Adding another storage

1. **Implement `BrowseIO`** in `src/adapters/<name>/index.ts`, keeping every promise above as `src/engine/sync/io.ts` words
   them. Import nothing above the engine: a storage may use `engine/sync` (for `StoreFailure` and its types) and its
   platform, and nothing else.
2. **Add the folder to `LAYERS`** in `test/support/layer-map.ts` with only what it may import and the packages it may use —
   `'adapters/local': { may: ['engine/sync'], packages: ['node:'] }` is the whole entry for the folder storage. A folder that
   is not in the map fails `test/architecture.test.ts` on purpose; adding one is a design decision.
3. **Run the contract**: `test/storage/<name>.contract.test.ts`, calling `storageContract(name, async () => ({ io, root,
   cleanup }))` with a folder made by `mkdtempSync(join(tmpdir(), 'dollar-duty-…'))` for each test. Never a real budget folder,
   never `~/Dropbox`, never a fixture in place. If the storage talks to a server, write a fake of that server in
   `test/support/` (as `fake-dropbox.ts` is) so the real client runs with no network, and cite the API's own docs where the
   fake could be wrong.
4. **A storage that cannot keep `create` atomic must not ship.** Run the contract's race test and believe it. A store with
   only a browser file picker cannot keep it (there is no "create if absent"), which is why the File System Access API
   storage is not built: the phone — the product — cannot use it, and a folder that lets two devices
   overwrite each other's device file is worse than Dropbox alone.
5. **Wire it where the storage is chosen**, which is the host and nowhere else: `Env.folder` in `src/engine/budget/session/types.ts`
   is the only seam. The phone wires Dropbox in `src/adapters/browser`; the command line picks Dropbox or a folder in
   `src/adapters/node/index.ts` (`--folder`, or the folder setup remembered).
