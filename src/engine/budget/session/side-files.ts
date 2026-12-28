// The files Dollar Duty keeps beside a budget, for what YNAB 4 has no place for (sync/entries-file.ts), as a session uses
// them: taken in after each sync, as another device may have changed them, and written when the person changes something.
// Each kind sits in this phone's record under its own name. Unread (offline, Dropbox failed) keeps what the phone had; a
// file of a later version keeps it too, and the status says why.
import { type FlagNames, flagNameChanges, liveFlagNames } from '../../core/flag-names';
import { chosenLook, lookOfCulture, type NumberLook, sameLook } from '../../core/number-look';
import { type Entries, type EntriesKind, laterVersion, readEntries, readRules, writeEntries } from '../../sync';
import { enteredLinePayees, withWaiting } from '../view';
import type { Desk } from './desk';
import { settingsToWrite } from './kept-settings';

/** The kinds that are only taken in after a sync. Settings, schedules and split payees have their own ways below. */
const PLAIN = [
  'targets',
  'views',
  'loans',
  'payees',
  'flags',
  'lines',
  'formats',
] as const satisfies readonly EntriesKind[];

export type SideFiles = ReturnType<typeof createSideFiles>;

export function createSideFiles(desk: Desk) {
  const { env, storage, statuses, synced, emit, read, save, generation } = desk;

  const tell = (at: string, reason: string) => {
    statuses.set(at, { kind: 'error', problem: { kind: 'failed', reason } });
    emit(at);
  };

  /** Writes `changes` to this device's own file of `kind` and gives every device's entries, merged. */
  const write = (at: string, device: string, kind: EntriesKind, changes: Record<string, unknown>): Promise<Entries> =>
    env.exclusive(() => writeEntries(env.folder, at, kind, device, changes, desk.now()));

  /** This device in the budget, to write a file as; throws, with words for the person, when it can't write one now. */
  function deviceFor(at: string, doing: string): string {
    desk.needsConnection(doing);
    const device = storage.devices.deviceGUID(at);
    if (!device) throw new Error('This device hasn’t synced the budget yet. Sync, then try again.');
    return device;
  }

  async function refresh(at: string, kind: (typeof PLAIN)[number]) {
    const g = generation();
    const found = await readEntries(env.folder, at, kind).catch(() => null);
    if (!found || g !== generation()) return;
    if ('unknown' in found) return tell(at, laterVersion(kind));
    const rec = read(at);
    if (JSON.stringify(rec[kind] ?? {}) === JSON.stringify(found.entries)) return;
    if (save(at, { ...rec, [kind]: found.entries }).saved) emit(at);
  }

  /** The budget's rules (dollar-duty.json), for a device that didn't make the budget, or one an earlier version switched. */
  async function refreshRules(at: string) {
    const g = generation();
    const found = await readRules(env.folder, at).catch(() => null);
    if (!found || g !== generation()) return;
    if ('unknown' in found)
      return tell(
        at,
        `This budget’s numbers follow rules (“${found.unknown}”) this version of Dollar Duty doesn’t know. Reload the app to update it.`,
      );
    const rec = read(at);
    if ((rec.rules ?? 'ynab4') === found.rules) return;
    if (save(at, { ...rec, rules: found.rules }).saved) emit(at);
  }

  /**
   * The settings kept with the budget, then those chosen here that its files lack are written. A budget is never held up
   * for them: unread, of a later version, or not written, this device goes on with its own, and what waits is tried at
   * the next sync.
   */
  async function refreshSettings(at: string) {
    const g = generation();
    const found = await readEntries(env.folder, at, 'settings').catch(() => null);
    if (!found || 'unknown' in found || g !== generation()) return;
    let settings = found.entries;
    const waiting = read(at).settingsWaiting;
    const device = storage.devices.deviceGUID(at);
    const changes = waiting ? settingsToWrite(settings, waiting) : {};
    if (Object.keys(changes).length) {
      if (!device) return;
      const written = await write(at, device, 'settings', changes).catch(() => null);
      if (!written || g !== generation()) return;
      settings = written;
    }
    const rec = read(at);
    // One chosen while this was writing still waits.
    const settingsWaiting =
      rec.settingsWaiting && JSON.stringify(rec.settingsWaiting) !== JSON.stringify(waiting)
        ? rec.settingsWaiting
        : undefined;
    if (!waiting && !settingsWaiting && JSON.stringify(rec.settings ?? {}) === JSON.stringify(settings)) return;
    if (save(at, { ...rec, settings, settingsWaiting }).saved) emit(at);
  }

  /**
   * The payees split lines have of their own, then those chosen here that the files lack are written, with what the lines
   * of entered schedules took from them (enteredLinePayees), before the schedule changes. As with the settings: not
   * written, they still show here, and the next sync tries again.
   */
  async function refreshLines(at: string) {
    const g = generation();
    const found = await readEntries(env.folder, at, 'lines').catch(() => null);
    if (!found || g !== generation()) return;
    if ('unknown' in found) return tell(at, laterVersion('lines'));
    const waiting = read(at).linesWaiting ?? {};
    const entities = synced.entities(at);
    const device = storage.devices.deviceGUID(at);
    const held = withWaiting(found.entries, waiting, desk.now());
    const changes = { ...(entities && enteredLinePayees(entities.values(), held)), ...waiting };
    const written =
      device && Object.keys(changes).length ? await write(at, device, 'lines', changes).catch(() => null) : null;
    if (g !== generation()) return;
    const rec = read(at);
    // One chosen while this was writing still waits.
    const still = Object.entries(rec.linesWaiting ?? {}).filter(
      ([id, payee]) => !written || JSON.stringify(payee) !== JSON.stringify(waiting[id]),
    );
    const linesWaiting = still.length ? Object.fromEntries(still) : undefined;
    const lines = withWaiting(written ?? found.entries, linesWaiting ?? {}, desk.now());
    if (!rec.linesWaiting && JSON.stringify(rec.lines ?? {}) === JSON.stringify(lines)) return;
    if (save(at, { ...rec, lines, linesWaiting }).saved) emit(at);
  }

  /**
   * Which of the budget's schedules only remind, as far as is known: unread gives what the phone had, and null when it
   * never read them; a file of a later version gives null too.
   */
  async function refreshSchedules(at: string): Promise<Entries | null> {
    const g = generation();
    const found = await readEntries(env.folder, at, 'schedules').catch(() => null);
    // Signed out, or the budget dropped, while it synced: nothing is written back on this phone.
    if (g !== generation() || !synced.entities(at)) return null;
    const rec = read(at);
    if (!found) return rec.schedules ?? null;
    if ('unknown' in found) {
      tell(at, laterVersion('schedules'));
      return null;
    }
    const schedules = found.entries;
    if (JSON.stringify(rec.schedules) === JSON.stringify(schedules)) return schedules;
    // Most budgets have no such file: that it was read is kept, and nothing on the screen changes.
    const shows = rec.schedules !== undefined || Object.keys(schedules).length > 0;
    if (save(at, { ...rec, schedules }).saved && shows) emit(at);
    return schedules;
  }

  /**
   * Sets entries of `kind` (or with null, removes them) for every device of the budget. Rejects, with words for the
   * person, when offline, before this device has synced, or when Dropbox refuses, changing nothing; and when only this
   * phone couldn't keep them. `doing` begins the first ("Changing a target"), `unkept` is the last.
   */
  async function set(
    at: string,
    kind: EntriesKind,
    changes: Record<string, unknown>,
    { doing, unkept }: { doing: string; unkept: string },
  ) {
    if (!at) return;
    const entries = await write(at, deviceFor(at, doing), kind, changes);
    if (!save(at, { ...read(at), [kind]: entries }).saved) throw new Error(unkept);
    emit(at);
  }

  return {
    /** Takes in every kind after a sync. Resolves to the schedules' settings, or null when they aren't known. */
    async refreshAll(at: string): Promise<Entries | null> {
      if (!at) return null;
      await refreshRules(at);
      for (const kind of PLAIN) await refresh(at, kind);
      await refreshLines(at);
      await refreshSettings(at);
      return refreshSchedules(at);
    },

    set,

    /** Sets what the flags are called, writing only the names that changed. */
    async setFlagNames(at: string, names: FlagNames) {
      const changes = flagNameChanges(liveFlagNames(read(at).flags), names);
      if (!Object.keys(changes).length) return;
      await set(at, 'flags', changes, {
        doing: 'Naming flags',
        unkept:
          'The flags’ names were saved in Dropbox, but this browser couldn’t keep them; they show at the next sync.',
      });
    },

    deviceFor,

    /** Starts `kind` in a budget just made by `device`; nothing is shown yet. */
    async start(at: string, device: string, kind: EntriesKind, entries: Record<string, unknown>) {
      const written = await write(at, device, kind, entries);
      save(at, { ...read(at), [kind]: written });
    },

    /** Keeps `look` as how the budget writes money while it is in `currencyLocale`; nothing is written when that is how it does already. */
    async keepLook(at: string, device: string, currencyLocale: string, look: NumberLook): Promise<void> {
      const own = lookOfCulture(currencyLocale);
      if (sameLook(look, chosenLook(read(at).formats, currencyLocale) ?? own)) return;
      const formats = await write(at, device, 'formats', { [currencyLocale]: sameLook(look, own) ? null : look });
      if (!save(at, { ...read(at), formats }).saved)
        throw new Error(
          'The number format was saved in Dropbox, but this browser couldn’t keep it; it shows at the next sync.',
        );
    },
  };
}
