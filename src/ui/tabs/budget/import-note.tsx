// The short explanation on the phone's Budget tab after an import from new YNAB on YNAB 4's rules, or from Actual:
// every account matches, and why Available to Budget can differ from the other app's. Shown once; Done marks it seen.
import { useMemo, useState } from 'react';
import type { Currency } from '../../../engine/budget/model';
import { importNoteLines, importWordsFor, NYNAB_IMPORT_WORDS } from '../../../engine/words/nynab-import';
import { useDevice } from '../../context';
import { importTourStore } from '../../sheets/pickers/import-tour-store';

export function ImportNote({ path, currency }: { path: string; currency: Currency }) {
  const { settings } = useDevice();
  const tours = useMemo(() => importTourStore(settings), [settings]);
  const [note, setNote] = useState(() => tours.kept(path));
  if (!note || note.seen) return null;
  const title = importWordsFor(note.app).noteTitle;
  const lines = importNoteLines(note, (walk) => currency.sign(walk.ours - walk.source) !== 0);
  const dismiss = () => {
    tours.mark(path, true);
    setNote(null);
  };
  return (
    <section className="ios-section import-note" aria-label={title}>
      <div className="ios-group">
        <div className="ios-row">
          <span className="ios-row-text grow">
            <span className="ios-row-title">{title}</span>
            {lines.map((line) => (
              <span key={line} className="ios-row-subtitle">
                {line}
              </span>
            ))}
          </span>
        </div>
        <button type="button" className="ios-row tinted" onClick={dismiss}>
          <span className="ios-row-label grow">{NYNAB_IMPORT_WORDS.note.done}</span>
        </button>
      </div>
    </section>
  );
}
