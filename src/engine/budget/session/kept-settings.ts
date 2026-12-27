// The settings kept with a budget for every device (sync/entries-file.ts), each on or off, by name. Which settings they
// are is the device's to say (engine/prefs/shared.ts); here they are carried as they are.
import type { Entries } from '../../sync';

export type KeptSettings = Record<string, boolean>;

/** Settings chosen on this device that the budget's files don't have yet. */
export interface WaitingSettings {
  changed: KeptSettings;
  /** The device's other settings: written along only when the budget has none kept yet, so they never replace another device's. */
  others: KeptSettings;
}

/** The settings in the files, less any value this version can't read. */
export const liveSettings = (entries: Entries | undefined): KeptSettings =>
  Object.fromEntries(
    Object.entries(entries ?? {}).flatMap(([name, e]) => (typeof e.value === 'boolean' ? [[name, e.value]] : [])),
  );

/** What the budget's files lack of what waits, given what they hold now; empty when there is nothing to write. */
export function settingsToWrite(found: Entries, waiting: WaitingSettings): KeptSettings {
  const want = Object.keys(found).length ? waiting.changed : { ...waiting.others, ...waiting.changed };
  return Object.fromEntries(Object.entries(want).filter(([name, on]) => found[name]?.value !== on));
}
