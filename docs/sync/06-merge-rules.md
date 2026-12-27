# Merge rules

How the devices of one budget come to agree, as rules anyone can implement. Every device keeps the whole budget. It writes
its own changes to files of its own, called diffs, and takes in everyone else's. YNAB 4 and Dollar Duty must reach the same
budget from the same files, so where a rule looks arbitrary, it still has to be followed.

Rules marked (†) can't be seen in the files themselves: they are known only from how YNAB 4 behaves when run or read.

## 1. Versions

- A device has a short id (`A` to `Z`, or `0` to `9` for Dollar Duty). Ids are ordered by character code.
- Each device numbers its changes 1, 2, 3… A **stamp** is one change of one device: `A-12`.
- **Knowledge** is, for each device, the highest number seen from it: `A-12,B-3`. In text it is sorted by device id. A device
  that isn't listed counts as 0, but one listed with 0 is written (`B-0`).
- Reading a stamp: exactly one `-`, or it is an error. The id is trimmed. The number is the whole number the rest starts with,
  after any spaces and an optional sign, held in 32 bits; 0 when there is none (so `3.ydiff` reads as 3).
- Reading knowledge: empty or missing text is "none" (null), not empty knowledge. A device listed twice counts at its highest.
- Knowledge **covers** a stamp when its number for that device is at least the stamp's. It covers other knowledge when it is
  at least as high for every device in either; "strictly" also needs one to be higher.
- Joining two takes the higher number for each device. Meeting takes the lower, with every device of either listed, at 0
  where one side lacks it.
- **Listing order** of files (†): leave out devices at 0, then walk both, sorted by id, side by side. At the first place they
  differ: if the ids differ, the one with the *smaller* id comes later; if the numbers differ, the higher comes later. If one
  runs out first, it comes earlier.

## 2. Which of two versions of an entity is newer

Every entity carries its stamp (`entityVersion`) and may carry the knowledge its writer had (`madeWithKnowledge`). Where that is
missing, the knowledge of whatever holds it stands in: the budget's for the local one, the diffs' for an incoming one. Needing it
and having neither is an error.

- The incoming version is **newer** when its writer's knowledge covers the local stamp. This is checked first.
- Otherwise the local one is newer when its knowledge covers the incoming stamp.
- Otherwise they are **concurrent**: neither writer had seen the other's.

## 3. Which diffs can be taken in

A diff runs from a start knowledge to an end knowledge.

- One whose end the budget *already* covers, as it stood before this round, is known, and skipped.
- One whose start is covered by what the budget knows plus the diffs already chosen can be taken in, and its end is then known.
- The candidates are gone through in the order given, again and again, until a whole pass adds none. The order they were chosen
  in is the order they are taken in. The rest can't be taken in yet: something before them is missing.

## 4. Taking diffs in

All chosen diffs are taken in as one.

- If the highest data version among them is above what this device reads, the whole import is refused and nothing changes.
- An item with no `entityId` is an error. An item without `madeWithKnowledge` gets its own diff's end, as text.
- Together the diffs start at the meet of their starts and end at the join of their ends.
- Several diffs may hold versions of one entity. They are gathered in order of arrival. A newcomer drops the kept ones it is
  newer than, and stays if it dropped any or is concurrent with any; if every kept one is newer, it is left out. The first always stays.
- Then, entity by entity, in the order each first arrived, and version by version in the order kept:
  - Nothing local: it is created as it came.
  - Incoming newer: its properties are written over the local ones. A property the incoming one doesn't have is left as it was.
  - Local newer: nothing happens.
  - Concurrent: exactly one wins, the same one on every device.
    1. Both already marked as settled conflicts (`isResolvedConflict`): the smaller device id wins, and no new stamp is needed (†).
    2. Only one is deleted (`isTombstone`): the deleted one wins.
    3. Otherwise the smaller device id wins.
    An incoming winner's properties are written over the held ones as above; a held winner is kept as it is. Between two
    changes of one device id (two devices sharing it by mistake) the incoming one wins (†). In cases 2 and 3 the entity
    then needs a new stamp.
  - Each step compares with what the earlier ones left, `madeWithKnowledge` included. When the entity is done, its
    `madeWithKnowledge` becomes null: from now on the budget's own knowledge speaks for it.
- The budget's knowledge is then joined with the diffs' end. On a first import, this is also the point counted as last published.
- Only after that, each entity that needs a new stamp gets this device's next number and `isResolvedConflict: true`, in the order
  they were settled. They count as this device's changes, to be published. How many numbers went this way is counted, as they come
  from no file.
- The highest data version ever taken in is remembered.
- If the device had no changes of its own before the import, its list of changes is emptied afterwards, unless one in it was
  stamped by this device after its last publish.

### Children kept as entities of their own

Some lists (a group's categories, a month's budgeted amounts, a payee's rules and places) are entities of their own that name their
parent. A diff should never hold such a list inside the parent. If one does (†), the list (null: one of none) replaces the parent's children: those in it
are put in as given, those of that parent and kind not in it are dropped, and the property is taken off the parent.

A list that has never held anything is null in a full file, and `[]` once it has. So when a child moves from one parent to another,
by an import or an edit, the list it left is remembered as `[]`.

## 5. This device's own changes

- A change writes some properties of an entity, or makes one (which needs a type). It gets the device's next number,
  `isResolvedConflict: false` and `madeWithKnowledge: null`. Deleting is setting `isTombstone`.
- Lines of a split (`subTransactions`) and halves of a match (`matchedTransactions`) travel inside their transaction. When a change
  gives such a list, each entry with no `entityVersion` gets a number of its own first, splits before matches, and the transaction last.
- A run of changes can be taken back whole: entities, numbers, change list and remembered lists are then as they were at its start.

## 6. Publishing

- Nothing to publish when the device's number hasn't moved since the last time. Publishing before any import is an error.
- The diff starts at the budget's knowledge with this device's number as last published, and ends at the budget's knowledge.
- It holds each entity in the change list that this device stamped after the last publish, in the order they entered the list. Child
  lists that are entities of their own are left out. `madeWithKnowledge` (null), `isResolvedConflict` and `isTombstone` (false) are
  always there.
- Afterwards the change list is empty and this point is the last published.

## 7. Making room in an ordered list

Groups are ordered by a whole number, `sortableIndex`, from -2147483648 to 2147483647. A new one goes halfway between its neighbours.
Where two neighbours leave no number between them, others move to make room. Any numbers that keep the order will do: devices
only read the order. Moving fewer is better, as each move is a change every device downloads.
