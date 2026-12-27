// The starter budget: someone who presses the landing page's "Open or create a budget" and has none in Dropbox gets one
// made (engine/budget start). Kept here: that they asked, across Dropbox's sign-in page and on to either view, and which
// budget was made, so its notice shows until closed. Nobody who did not ask gets one: with the last budget deleted, or
// after connecting again, an empty folder stays empty.
import type { Settings } from './index';

const STARTER = { name: 'starter', defaults: { asked: false, path: '' } };

export function starterOf(settings: Pick<Settings, 'section'>) {
  const kept = settings.section(STARTER.name, STARTER.defaults);
  const patch = (next: Partial<typeof STARTER.defaults>) => kept.set({ ...kept.get(), ...next });
  return {
    /** Whether the person asked for a budget to be opened or made, and none has opened since. */
    asked: () => kept.get().asked,
    ask: (asked: boolean) => patch({ asked }),
    /** A budget opened, so the ask is answered. */
    answered: () => kept.get().asked && patch({ asked: false }),
    /** The starter budget was made at `path`. */
    made: (path: string) => patch({ asked: false, path }),
    /** Whether the budget at `path` is the starter, its notice not closed yet. */
    isNew: (path: string) => path !== '' && kept.get().path === path,
    closeNotice: () => patch({ path: '' }),
  };
}
