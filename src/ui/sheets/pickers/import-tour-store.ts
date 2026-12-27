// The short note kept on this phone after an import from new YNAB on YNAB 4's rules, per budget (by its path): what
// the import found, and whether the note has been seen. It lives in the phone's settings store (never in the budget), so
// the note shows once on the Budget tab the phone lands on, and a browser without storage simply shows it once.
import type { Settings } from '../../../engine/prefs';
import type { ImportTour } from '../../../engine/words/import-tour';

export interface KeptImportTour extends ImportTour {
  seen: boolean;
}

export function importTourStore(settings: Settings) {
  const section = settings.section<{ budgets: Record<string, KeptImportTour> }>('import-tour', { budgets: {} });
  const read = (path: string): KeptImportTour | null => {
    const kept = section.get().budgets[path];
    return kept && typeof kept.accounts === 'number' && Array.isArray(kept.walks)
      ? {
          ...(kept.app === 'Actual' && { app: kept.app }),
          accounts: kept.accounts,
          walks: kept.walks,
          seen: !!kept.seen,
        }
      : null;
  };
  const write = (path: string, tour: KeptImportTour) =>
    section.set({ budgets: { ...section.get().budgets, [path]: tour } });
  return {
    keep(path: string, tour: ImportTour) {
      write(path, { ...tour, seen: false });
    },
    kept: read,
    mark(path: string, seen: boolean) {
      const tour = read(path);
      if (tour) write(path, { ...tour, seen });
    },
  };
}
