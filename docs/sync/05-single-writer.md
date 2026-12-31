# One writer per device, and one device per budget

The rules behind the cross-tab sync lock (`src/engine/sync/lock.ts`), the device each budget remembers, and the Devices page.
The code and tests cite them by letter and number.

## Why

Dollar Duty keeps its device identity (deviceGUID, letter) and the changes not uploaded yet in localStorage. Every tab of one
origin shares that storage, so without a lock two tabs could write as the same device at once. YNAB 4 expects one writer per
device. Tested against YNAB 4 itself (`test/budget/two-tabs.test.ts` keeps both cases):

| Case | Result |
|---|---|
| Both tabs upload from different starts | Two files from one device use the same version stamps for different rows. Which one wins depends on the order of the files. |
| Tab 1 uploads, YNAB 4 imports it, then tab 2's upload lands | YNAB 4 takes tab 2's changes as already known and never imports them. They are lost without a word. |

Device letters are the other limit. YNAB 4 has 26 (A to Z) and never frees one; with all 26 taken, a new YNAB 4 install cannot
open the budget. So Dollar Duty registers as a digit, 0 to 9 (`src/engine/sync/letters.ts`), and keeps the one it has.

## L. One sync at a time per storage

- **L1. Every Dropbox write happens inside one exclusive Web Lock.** It wraps the whole of a sync: reading the folder,
  registering, publishing, the device file, and clearing what waited. The folder is read once the lock is held, so a tab that
  waited never publishes from what it loaded before another tab's upload.
- **L2. No lock, no sync.** Where the browser has no Web Locks, sync fails with a message saying why. Entries still save on the
  device.
- **L3. A tab that has to wait says so**, and syncs as soon as the lock is free. The holder sends what the waiting tab queued,
  so waiting loses nothing.
- **L4. No timeout, no stealing.** Either would let two writers run. A frozen tab therefore blocks the others until it resumes
  or is closed, and entries wait. Being right comes before being quick.
- **L5. One lock name per storage.** The demo lives in memory in one tab, so its lock grants every request.
- **L6. Errors release the lock.** A failed sync lets the next one run.

Tests: `test/sync/lock.test.ts`, `test/budget/two-tabs.test.ts`, `test/budget/session.test.ts`.

## E. Remember the device per budget

- **E1.** Storage keeps the device of each budget, written after every sync whose device differs from the one remembered.
- **E2.** Opening a budget restores its device: picking it again, switching away and back, or signing out and in keeps it.
- **E3.** A remembered device is used only if the folder still has it. After YNAB 4 moves a budget to a new data folder
  (Compact Budget, Fresh Start), Dollar Duty registers afresh. It never writes as a device whose file isn't its own.
- **E4.** A wiped browser gets a new device: nothing in a browser survives "Clear History and Website Data".
- **E5.** A registration cut off part-way is the same device on the next try: the GUID is kept before the sync that registers it.

Tests: `test/budget/session.test.ts`, `test/budget/device-identity.test.ts`, `test/sync/exchange.test.ts`.

## I. Publish only from the whole budget

- **I1.** A snapshot that is in the folder but fails to download fails the sync. Starting from another device's older snapshot
  could reuse version stamps, and YNAB 4 would skip those changes. One that is missing or can't be parsed still falls back.
- **I2.** Nothing is published while the load left anything out: an unreadable device file or diff, or a diff that arrived before
  the one it follows. The sync says Dropbox is still syncing, and tries again next time.
- **I3.** Nothing is published from a load that reaches less far than this device's own file says it had.
- **I4.** Nothing is published to a folder older than what this device already sent. Its own file there is just as old, so I3
  can't tell. After each sync the device keeps, with its identity (E1), the data folder's name and its highest change there.
  A folder of that name whose changes from this device stop short of it, or that lacks this device, is refused before
  anything is written, and entries wait until it catches up. Such a folder comes from Dropbox's app not having caught up, or
  from an older copy put in its place. Another data folder's name (Compact Budget, Fresh Start, a restored backup) starts
  again, as E3 says, and so does a device whose letter another device holds. With nothing kept yet, I1 to I3 alone apply.

Tests: `test/budget/incomplete-folder.test.ts`, `test/budget/older-folder.test.ts`, `test/agent/older-folder.test.ts`,
`test/sync/exchange.test.ts`.

## W. Show how many device letters are used

- **W1.** Every sync records the budget's devices: letter, name, kind, and which one is this browser.
- **W2.** Settings shows how many of the 26 letters are used, lists the devices, and says why the number matters.
- **W3.** From 20 used, Settings warns: that leaves room for six more installs. At 26 it says a new YNAB 4 install can't open the
  budget. The way to free letters is YNAB 4's own Compact Budget, once every device has synced.

Dollar Duty does not remove old devices itself: a YNAB 4 still running would find a letter had changed hands and ask to reload
the budget, and a letter used again too early makes it skip changes.

Tests: `test/ui/devices-page.test.ts`, `test/sync/letters.test.ts`.

## Known limits

- A Safari tab loses its storage after 7 days without use; an app on the Home Screen does not. Each loss costs a device.
- When each device was last active is not shown.
