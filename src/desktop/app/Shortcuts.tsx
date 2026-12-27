// Keyboard shortcuts, from the Help menu (HelpMenu.tsx), laid out as claude.ai's: a search that stays on top, then every
// key the desktop answers, by where it works, each key in a cap of its own at the end of its row.
import { useState } from 'react';
import { keyCaps, matchingShortcuts, shortcuts } from '../model/menubar';
import { Dialog, SearchField } from '../kit';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function Keys({ keys }: { keys: string }) {
  return (
    <span className="dd-keys">
      {keyCaps(keys).map((part, i) => {
        const key = `${i}-${'word' in part ? part.word : part.caps.join('')}`;
        if ('word' in part) return <span key={key}>{part.word}</span>;
        return (
          <span key={key} className="dd-chord">
            {part.caps.map((c) => (
              <kbd key={c}>{c}</kbd>
            ))}
          </span>
        );
      })}
    </span>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [find, setFind] = useState('');
  const rows = matchingShortcuts(shortcuts(MAC), find);
  return (
    <Dialog title="Keyboard shortcuts" width={520} className="dd-shortcuts" onClose={onClose}>
      <SearchField label="Search shortcuts" value={find} onChange={setFind} />
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard must reach it */}
      <section className="dd-shortcuts-list" aria-label="Shortcuts" tabIndex={0}>
        {[...new Set(rows.map((r) => r.where))].map((where) => (
          <section key={where}>
            <h3>{where}</h3>
            {rows
              .filter((r) => r.where === where)
              .map((r) => (
                <div key={r.keys} className="dd-shortcuts-row">
                  <span>{r.what}</span>
                  <Keys keys={r.keys} />
                </div>
              ))}
          </section>
        ))}
        {rows.length === 0 && (
          <p role="status" className="dd-none-found">
            No shortcuts match “{find.trim()}”.
          </p>
        )}
      </section>
    </Dialog>
  );
}
