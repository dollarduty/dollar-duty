# REVIEW: keep the just-uploaded file cached, so saving a target skips one Dropbox round trip

(Root-level writes are not permitted here; the review lives in `src/REVIEW.md`.)

## Problem

Saving a target (or a view, loan detail, etc.) runs `setTarget` → `budget.setTargets` → `sideFiles.set`
(`src/engine/budget/session/open-budget.ts:160-169`, `src/engine/budget/session/side-files.ts:156-166`).
`set` calls `writeEntries` inside `env.exclusive`:

- `src/engine/budget/session/side-files.ts:34-35`: `write` runs `writeEntries(env.folder, at, kind, device, changes, now)`
  under the sync lock.

`writeEntries` (`src/engine/sync/entries-file.ts:103-123`) does, in order:

1. `readEntries` (`entries-file.ts:72-94`): `io.list(budgetPath)` (line 74), then `io.read` for every device's
   `dollar-duty.<kind>.<device>.json` (line 79).
2. A second `io.list(budgetPath)` to decide `io.write` vs `io.create` (line 120).
3. `io.write` or `io.create` with the merged text (line 121).

In the Dropbox folder adapter (`src/adapters/dropbox/index.ts`):

- `list` → `entries` → `listFolder`: one Dropbox `files/list_folder` RPC.
- `read` (now lines 593-612) skips a download only when the file's revision from the last listing equals the kept
  revision (`if (rev && have?.rev === rev) return have.text;` line 600). Otherwise it calls `files/download`
  (lines 602-607).
- Before this change, `write` (lines 606-610) and `create` (lines 612-617) **deleted** the kept copy
  (`kept.delete(key(path))` and `store.drop`) *before* uploading, and `upload` discarded Dropbox's response
  metadata, which contains the new revision.

So after every save, the next save of the same kind downloads this device's own file again, even though this
device just wrote it and is the only writer of that filename (one file per device and kind,
`entries-file.ts:6-10`). On the demo/local folder there is no network, so this is invisible there; on the real
budget it adds one sequential Dropbox round trip to every save.

## What stays as it is (deliberate, checked before editing)

- Reading every device's entries and merging before writing: required for newest-stamp-wins, removals
  propagating, and resilience if one device's file is lost (`entries-file.ts:6-10`; tests in
  `test/sync/targets-file.test.ts:35-70`).
- Writing the whole merged set back to this device's file: the redundancy that makes the above hold.
- The second listing before choosing `write` vs `create`: deliberate, so a first write uses Dropbox's "add"
  mode and cannot overwrite an existing file (`entries-file.ts:120`, `dropbox/index.ts:612-617`).
- Closing the editor only after the write resolves (`src/desktop/budget/Inspector.tsx:611-622`): wanted.

## Change made

Only `src/adapters/dropbox/index.ts`:

1. `upload` (now lines 689-709): reads the success response body and returns the new `rev` from its metadata JSON,
   using the existing `revOf` helper (now lines 681-687). If the body isn't JSON or has no `rev`, it returns `null`
   (the previous behaviour of not caching).
2. Replaced the pre-upload `kept.delete`/`store.drop` in `write` (now 614-617) and `create` (now 620-623) with
   `keepUpload` (lines 561-566): after a successful upload with a known revision it stores the uploaded text in
   `kept` and the persistent `store` under that revision, through the shared `remember` helper (lines 550-560,
   also used by `read`), so the trim-once logic lives in one place. When the revision is unknown, it drops the kept
   copy as before so nothing stale is ever served.

Effect: `readEntries` right after a save still lists the folder (fresh revision), sees the kept copy matches that
revision, and skips the download. Save goes from four sequential Dropbox requests (list, download own file,
list, upload) to three (list, list, upload). First launch / first save of a kind is unchanged.

Safety: `read` still only serves a kept copy whose revision equals the revision from the latest listing; a
failed upload leaves the previous kept copy with the old revision, which will not match a changed listing, so
it is downloaded instead. Other devices' files are cached by the same mechanism as before.

## Sanity check and tests

- Tests added in `test/browser/dropbox.test.ts` (`files this device just uploaded`): a written file and a
  created file are each read back after a fresh listing without being downloaded again; the write case seeds an
  older cached copy to check the new text replaces it.
- No shell or browser is available in this environment; the project's check runs the type check and tests
  after the edit. The local demo uses `env.folder`, not Dropbox, so a browser check there only sanity-checks
  saving a target functionally, not the saved round trip.
