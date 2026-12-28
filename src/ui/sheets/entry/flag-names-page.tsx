// What each flag is called, all six at once, pushed from the entry sheet's flag row. A blank one goes by its colour.
import { useState } from 'react';
import { FLAG_NAME_MAX, FLAGS, type FlagNames } from '../../../engine/budget/model';
import { failureWords } from '../../../engine/words/problem';
import { FLAG_COLORS, Icon } from '../../kit';

/** The flags' names, and how to save them all; rejects, with words for the person, when it can't. */
export interface FlagNaming {
  names: FlagNames;
  save: (names: FlagNames) => Promise<void>;
}

export function FlagNamesPage({ flags, back }: { flags: FlagNaming; back: () => void }) {
  const [names, setNames] = useState<FlagNames>(flags.names);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await flags.save(names);
      back();
    } catch (e) {
      setProblem(failureWords(e));
      setBusy(false);
    }
  };
  return (
    <form
      className="ios-page-body"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
    >
      <div className="ios-group with-icons">
        {FLAGS.map((f) => (
          <label key={f} className="ios-row">
            <span className="ios-row-icon">
              <Icon name="flag" color={FLAG_COLORS[f]} />
            </span>
            <input
              className="ios-field"
              value={names[f] ?? ''}
              placeholder={f}
              maxLength={FLAG_NAME_MAX}
              enterKeyHint="done"
              aria-label={`${f} flag’s name`}
              onInput={(e) => {
                const name = e.currentTarget.value;
                setNames((n) => ({ ...n, [f]: name }));
              }}
            />
          </label>
        ))}
      </div>
      <p className="ios-section-footer">YNAB4 shows the colors only.</p>
      {problem && (
        <p className="entry-save-error" role="alert">
          {problem}
        </p>
      )}
      <div className="ios-group">
        <button type="submit" className="ios-row tinted" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  );
}
