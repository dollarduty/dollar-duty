// "Open a budget": the budget menu's Switch budget, and the first thing shown when the YNAB folder has none. It works as a
// file dialog does: places at the side, the path and a search over the list, and columns that sort. What the list holds
// and its order are model/budget-files.ts; budget-chooser.css draws it.
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type { Choice } from '../../engine/budget/session';
import { CHOOSE_A_FOLDER, YNAB4_NOT_HERE } from '../../engine/words/budget-picker';
import { problemWords } from '../../engine/words/problem';
import { budgetEntries, budgetEntry, type BudgetEntryKind } from '../../views/budget-actions';
import { useBudgets, useDevice } from '../data/context';
import { folderWords, noteBudgetListing } from '../data/recents';
import { Button, Icon, IconButton, LaunchOverlay, nextSort, type Sort, SortHead, TextField } from '../kit';
import {
  editedDay,
  matchingChoices,
  naturalSort,
  orderedChoices,
  pathSteps,
  PLACES,
  placeOf,
  type Where,
} from '../model/budget-files';
import { ImportBudget } from './ImportBudget';
import { NewBudget } from './NewBudget';

/** A dialog over the dimmed app. While switching, Close, Escape or a click outside goes back to the open budget; with none
 *  open it stays until one is chosen. The open budget is in the list but cannot be picked again. `fromImport`: Import's
 *  YNAB 4 opened it, so it starts at Dropbox, offers no Import or New budget of its own, and says what to do when the
 *  budget isn't there; closing it goes back to Import. */
export function BudgetChooser({
  current,
  fromImport = false,
  onCancel,
}: {
  current: string;
  fromImport?: boolean;
  onCancel?: () => void;
}) {
  const budgets = useBudgets();
  const { site } = useDevice();
  const [at, setAt] = useState<Where>(fromImport ? '/' : undefined);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [problem, setProblem] = useState('');
  const [opening, setOpening] = useState('');
  const [entry, setEntry] = useState<BudgetEntryKind | null>(null);
  const [tries, setTries] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>(null);
  const list = useRef<HTMLDivElement>(null);
  // Going into a folder from its row takes that row away: the focus moves to the new list, not nowhere.
  const entered = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Try again reads the folder again
  useEffect(() => {
    let live = true;
    setChoices(null);
    setProblem('');
    budgets.find(at).then(
      (found) => {
        if (!live) return;
        if (!found.problem) noteBudgetListing(at, found.choices);
        setChoices(found.choices);
        setProblem(found.problem ? problemWords(found.problem) : '');
      },
      (e) => live && setProblem(String((e as Error)?.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [budgets, at, tries]);
  useEffect(() => {
    if (!entered.current || (!choices && !problem)) return;
    entered.current = false;
    (list.current?.querySelector<HTMLElement>('[data-row]') ?? list.current)?.focus();
  }, [choices, problem]);

  const busy = opening !== '';
  // Once a budget is opening there is no going back to the old one (an import that has begun writing blocks it too:
  // BudgetEntryOverlay below).
  const close = busy ? undefined : onCancel;
  if (entry)
    return <BudgetEntryOverlay kind={entry} current={current} onClose={close} onCancel={() => setEntry(null)} />;

  const go = (to: Where) => {
    if (busy) return;
    setQuery('');
    setSort(null);
    setAt(to);
  };
  const pick = (c: Choice) => {
    if (busy || c.path === current) return;
    if (c.kind === 'folder') {
      entered.current = true;
      go(c.path);
      return;
    }
    setOpening(c.path);
    void budgets.open(c.path);
  };
  const browsing = at !== undefined;
  // A browsed folder's name is in the path already, so its rows don't repeat it.
  const folderOf = (c: Choice) => (browsing ? '' : folderWords(c.path));
  const natural = naturalSort(at);
  const rows = problem ? [] : orderedChoices(matchingChoices(choices ?? [], query, folderOf), sort ?? natural);
  const onSort = (key: string) => setSort(nextSort(sort, key, natural));
  const entries = budgetEntries({ import: () => setEntry('import'), new: () => setEntry('new') });
  /** No budgets in the YNAB folder: the message offers Import first, so the foot doesn't repeat it. */
  const none = !fromImport && !browsing && !problem && choices?.length === 0;

  return (
    <LaunchOverlay label="Open a budget" width={680} onClose={close}>
      <div className="dd-files">
        <header className="dd-files-head">
          <h2>Open a budget</h2>
          {onCancel && <IconButton icon="close" label="Close" size={12} isDisabled={busy} onPress={onCancel} />}
        </header>
        <div className="dd-files-body">
          <nav className="dd-files-places" aria-label="Places">
            {PLACES.map((p) => (
              <button
                key={p.name}
                type="button"
                aria-current={p === placeOf(at) ? 'true' : undefined}
                disabled={busy}
                onClick={() => go(p.at)}
              >
                {p.name}
              </button>
            ))}
          </nav>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys go through the rows, which are buttons */}
          <div className="dd-files-main" onKeyDown={rowKeys}>
            <div className="dd-files-bar">
              <Path at={at} onGo={go} />
              {!none && (
                <span className="dd-files-search">
                  <Icon name="search" size={14} />
                  <TextField
                    type="search"
                    aria-label="Search this list"
                    placeholder="Search this list"
                    // A file dialog opens ready to type in; Down goes on to the rows.
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    value={query}
                    onChange={setQuery}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && query.trim()) {
                        // The open budget can't be picked, so Enter goes to the first row that can.
                        const first = rows.find((c) => c.path !== current);
                        if (first) pick(first);
                      } else if (e.key === 'Escape' && query) {
                        // Escape steps back one thing at a time: what is typed, then the dialog.
                        e.preventDefault();
                        e.stopPropagation();
                        setQuery('');
                      }
                    }}
                  />
                </span>
              )}
            </div>
            <div className="dd-files-list" ref={list} tabIndex={-1}>
              {problem ? (
                <div className="dd-files-message" role="alert">
                  <p className="dd-files-problem">{problem}</p>
                  <Button variant="primary" onPress={() => setTries((n) => n + 1)}>
                    Try again
                  </Button>
                </div>
              ) : !choices ? (
                <div className="dd-files-message" aria-busy="true">
                  <p className="dd-chooser-quiet">Reading Dropbox…</p>
                  {[46, 32, 40].map((w) => (
                    <span key={w} className="dd-ghost-bar" style={{ width: `${w}%` }} aria-hidden="true" />
                  ))}
                </div>
              ) : none ? (
                <div className="dd-files-message">
                  <p>
                    There are no YNAB4 budgets in the YNAB folder of this Dropbox. Coming from nYNAB or Actual Budget?
                    Import your budget.
                  </p>
                  {/* Someone arriving from new YNAB has no budget here yet: bringing theirs comes first, as on the phone. */}
                  <div className="dd-files-actions">
                    {entries.map((e) => (
                      <Button key={e.kind} variant={e.kind === 'import' ? 'primary' : 'normal'} onPress={e.onSelect}>
                        {e.label}
                      </Button>
                    ))}
                    <Button onPress={() => go('/')}>{CHOOSE_A_FOLDER}</Button>
                    {/* The demo runs in this browser only: nothing of it is written to Dropbox. */}
                    <Button onPress={() => window.location.assign(site.desktop.demo)}>Try the demo</Button>
                  </div>
                </div>
              ) : !choices.length ? (
                <p className="dd-files-message">
                  There are no YNAB4 budgets in {browsing ? 'this folder' : 'the YNAB folder of this Dropbox'}.
                </p>
              ) : !rows.length ? (
                <p className="dd-files-message">Nothing in this list matches “{query.trim()}”.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <SortHead id="name" sort={sort} natural={natural} onSort={onSort}>
                        Name
                      </SortHead>
                      {/* Only the YNAB folder's list reads when each budget was edited. */}
                      {browsing ? (
                        <td />
                      ) : (
                        <SortHead id="edited" sort={sort} natural={natural} onSort={onSort}>
                          Edited
                        </SortHead>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <ChooserRow
                        key={c.path}
                        choice={c}
                        folder={c.kind === 'budget' ? folderOf(c) : ''}
                        here={c.path === current}
                        opening={c.path === opening}
                        disabled={busy}
                        onPick={() => pick(c)}
                      />
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
        {!none && (
          <footer className="dd-files-foot">
            {fromImport ? (
              <p>{YNAB4_NOT_HERE}</p>
            ) : (
              entries.map((e) => (
                <Button key={e.kind} isDisabled={busy} onPress={e.onSelect}>
                  {e.label}
                </Button>
              ))
            )}
          </footer>
        )}
      </div>
    </LaunchOverlay>
  );
}

/** Import budget and New budget as overlays, from the budget menu and from the chooser above. `onClose` dismisses the whole
 *  overlay (Escape, a press outside); `onCancel` is the form's Cancel, which may go back one step to a chooser instead.
 *  Once an import has begun writing the budget, the overlay can't be dismissed. Import's YNAB 4 is the chooser over it. */
export function BudgetEntryOverlay({
  kind,
  current,
  onClose,
  onCancel = onClose,
}: {
  kind: BudgetEntryKind;
  current: string;
  onClose?: () => void;
  onCancel?: () => void;
}) {
  const cancel = onCancel ?? (() => {});
  const [writing, setWriting] = useState(false);
  const [ynab4, setYnab4] = useState(false);
  if (ynab4) return <BudgetChooser fromImport current={current} onCancel={() => setYnab4(false)} />;
  return (
    <LaunchOverlay label={budgetEntry(kind).heading} onClose={writing ? undefined : onClose} width={480}>
      {kind === 'import' ? (
        <ImportBudget onCancel={cancel} onOpenYnab4={() => setYnab4(true)} onBusyChange={setWriting} />
      ) : (
        <NewBudget onCancel={cancel} />
      )}
    </LaunchOverlay>
  );
}

/** One budget or folder. Its name is the button, whose hit area is the whole row. The open budget's stays reachable with
 *  the arrow keys, so it is said, not skipped. `pin` holds a state on for the stories. */
export function ChooserRow({
  choice,
  folder,
  here,
  opening,
  disabled = false,
  pin,
  onPick,
}: {
  choice: Choice;
  folder: string;
  here: boolean;
  opening: boolean;
  disabled?: boolean;
  pin?: 'hover' | 'press' | 'focus';
  onPick?: () => void;
}) {
  return (
    <tr className="dd-file" data-here={here || undefined} data-opening={opening || undefined} data-pin={pin}>
      <td>
        <button
          type="button"
          data-row=""
          aria-disabled={here || disabled || undefined}
          aria-current={here || undefined}
          onClick={onPick}
        >
          <Icon name={choice.kind} size={16} className="dd-file-glyph" />
          {/* Names come in any script, so each is isolated from the words around it. */}
          <span className="dd-file-names">
            <span className="dd-file-name" title={choice.name}>
              <bdi>{choice.name}</bdi>
            </span>
            {folder && (
              <span className="dd-file-folder">
                <bdi>{folder}</bdi>
              </span>
            )}
          </span>
        </button>
      </td>
      <td>
        {opening ? (
          <span className="dd-file-end" role="status">
            <span className="dd-spin" aria-hidden="true" />
            Opening…
          </span>
        ) : here ? (
          <span className="dd-file-end">
            <Icon name="check" size={14} />
            Open now
          </span>
        ) : choice.kind === 'folder' ? (
          <Icon name="chevron-right" size={12} className="dd-file-into rtl-mirror" />
        ) : (
          <bdi className="dd-file-end">{editedDay(choice.edited)}</bdi>
        )}
      </td>
    </tr>
  );
}

/** Where the list is: each folder above it is a button. */
function Path({ at, onGo }: { at: Where; onGo: (to: Where) => void }) {
  const steps = pathSteps(at);
  return (
    <nav className="dd-files-path" aria-label="Folder">
      {steps.map((s, i) => (
        <span key={s.at ?? ''} className="dd-files-step">
          {i > 0 && <Icon name="chevron-right" size={10} className="rtl-mirror" />}
          {i === steps.length - 1 ? (
            <span aria-current="location" title={s.name}>
              <bdi>{s.name}</bdi>
            </span>
          ) : (
            <Button variant="bare" aria-label={s.cut ? `Up to ${s.name}` : undefined} onPress={() => onGo(s.at)}>
              <bdi>{s.cut ? '…' : s.name}</bdi>
            </Button>
          )}
        </span>
      ))}
    </nav>
  );
}

/** Up and Down go through the rows, from the search too; Home and End go to the ends. Up from the first row goes back to the search. */
function rowKeys(e: KeyboardEvent<HTMLElement>) {
  const inSearch = (e.target as HTMLElement).tagName === 'INPUT';
  if (!['ArrowDown', 'ArrowUp', ...(inSearch ? [] : ['Home', 'End'])].includes(e.key)) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
  if (!rows.length) return;
  e.preventDefault();
  const now = rows.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'ArrowUp' && now <= 0) e.currentTarget.querySelector('input')?.focus();
  else
    rows[
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? rows.length - 1
          : e.key === 'ArrowDown'
            ? Math.min(now + 1, rows.length - 1)
            : now - 1
    ].focus();
}
