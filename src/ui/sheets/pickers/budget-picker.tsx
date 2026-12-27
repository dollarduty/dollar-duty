// Choosing the YNAB 4 budget this phone writes to. Budgets are found in the YNAB folder of Dropbox
// and listed by name, like a list of options in Settings: tapping a row picks it, and the current
// one has a checkmark. Browsing Dropbox's folders is only the fallback, for budgets kept elsewhere.
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import type { Choice, FirstBudget } from '../../../engine/budget/session';
import { NEW_BUDGET_CHOICES, starterBudget } from '../../../engine/edit';
import type { Settings } from '../../../engine/prefs';
import { starterOf } from '../../../engine/prefs/starter';
import { useAccountEmail, useBudget, useDevice, useUiMemory } from '../../context';
import { type IosNavStack, type IosSheet, useElementEvent, CloseButton } from '../../kit';
import { listingWords } from '../../../engine/words/problem';
import { budgetEntries, budgetEntry } from '../../../views/budget-actions';
import { CHOOSE_A_FOLDER, CHOOSE_ANOTHER_FOLDER, YNAB4_NOT_HERE } from '../../../engine/words/budget-picker';
import { Chevron } from './chevron';
import { ImportBudgetPages } from './import-budget';
import { NewBudgetForm } from './new-budget';

type Load<T> = { kind: 'loading' } | { kind: 'ok'; value: T } | { kind: 'error'; message: string };

/** The budgets in a folder (the YNAB folder without `path`), loaded once per `attempt`. */
function useChoices(path: string | undefined, attempt: number, cache = false): Load<Choice[]> {
  const budget = useBudget();
  const { account } = useDevice();
  const email = useAccountEmail();
  // Kept for the session, so opening the list again from Settings shows it at once. It is the list of one Dropbox
  // account, so another account (or none) never finds it.
  const memory = useUiMemory();
  const kept = (who: string) => {
    const cached = memory.budgets;
    return cache && who && cached && cached.email === who ? cached.choices : null;
  };
  const [state, setState] = useState<Load<Choice[]>>(() => {
    const choices = kept(email);
    return choices ? { kind: 'ok', value: choices } : { kind: 'loading' };
  });
  useEffect(() => {
    let live = true;
    if (!kept(email)) setState({ kind: 'loading' });
    // The list is kept under the account it was loaded for: the account is read as the list loads, so the two agree.
    void Promise.all([account.email().catch(() => ''), budget.find(path)]).then(([who, { choices, problem }]) => {
      if (!live) return;
      // A list already shown stays when it can't be loaded again.
      if (problem) return kept(who) ? undefined : setState({ kind: 'error', message: listingWords(problem) });
      if (cache && who) memory.budgets = { email: who, choices };
      setState({ kind: 'ok', value: choices });
    });
    return () => {
      live = false;
    };
  }, [path, attempt]);
  return state;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Edited today", "Edited 3 days ago", "Edited 12 Mar 2026". */
export function editedLabel(iso: string, now = new Date()): string {
  const day = (d: Date) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
  const then = new Date(iso);
  const days = day(now) - day(then);
  if (days <= 0) return 'Edited today';
  if (days === 1) return 'Edited yesterday';
  if (days < 7) return `Edited ${days} days ago`;
  return `Edited ${then.getDate()} ${MONTHS[then.getMonth()]} ${then.getFullYear()}`;
}

/** The budgets as a list of options, or why there aren't any. */
export function BudgetChoices({
  current,
  onPick,
  onChooseFolder,
  onCreate,
  onImport,
}: {
  current: string | null;
  onPick: (path: string) => void;
  /** Creating a budget is offered when the caller has somewhere to show the form. */
  onCreate?: () => void;
  /** Importing a budget from new YNAB is offered when the caller has somewhere to show it. */
  onImport?: () => void;
  /** Browsing folders is offered when the caller has somewhere to browse. */
  onChooseFolder?: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const state = useChoices(undefined, attempt, true);
  const retry = () => setAttempt((n) => n + 1);
  const entries = budgetEntries({ import: onImport, new: onCreate });
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error')
    return (
      <Unavailable title="Can’t Reach Dropbox" detail={state.message}>
        <button type="button" className="ios-empty-button" onClick={retry}>
          Try Again
        </button>
      </Unavailable>
    );
  if (!state.value.length)
    return (
      <Unavailable title="No Budgets Found" detail="Dollar Duty looks in the YNAB folder of your Dropbox.">
        {entries.map((e) => (
          <button type="button" key={e.kind} className="ios-empty-button" onClick={e.onSelect}>
            {e.label}
          </button>
        ))}
        {onChooseFolder && (
          <button type="button" className="ios-empty-button" onClick={onChooseFolder}>
            {CHOOSE_A_FOLDER}
          </button>
        )}
      </Unavailable>
    );
  return (
    <>
      <section className="ios-section">
        <div className="ios-group">
          {state.value.map((b) => (
            <BudgetRow
              key={b.path}
              name={b.name}
              detail={b.edited ? editedLabel(b.edited) : null}
              selected={b.path === current}
              onPick={() => onPick(b.path)}
            />
          ))}
        </div>
        <p className="ios-section-footer">Budgets in the YNAB folder of your Dropbox.</p>
      </section>
      {(entries.length > 0 || onChooseFolder) && (
        <section className="ios-section">
          <div className="ios-group">
            {entries.map((e) => (
              <button type="button" key={e.kind} className="ios-row tinted" onClick={e.onSelect}>
                <span className="ios-row-label grow">{e.label}</span>
              </button>
            ))}
            {onChooseFolder && (
              <button type="button" className="ios-row tinted" onClick={onChooseFolder}>
                <span className="ios-row-label grow">{CHOOSE_ANOTHER_FOLDER}</span>
              </button>
            )}
          </div>
        </section>
      )}
    </>
  );
}

/** The Budget menu's quick budget switcher: the same list as Settings, in a sheet. */
export function BudgetPickerSheet({
  current,
  onPick,
  onClose,
}: {
  current: string | null;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  const [folders, setFolders] = useFolderPages(nav);
  const [creating, setCreating] = useCreatePage(nav);
  const importBusy = useRef(false);
  const [importing, setImporting] = useCreatePage(nav, 'import-budget', importBusy);
  useElementEvent(sheet, 'closed', onClose);
  // Once an import has begun writing, the sheet can't be closed until it finishes.
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const lock = (e: Event) => {
      if (importBusy.current) e.preventDefault();
    };
    el.addEventListener('dismiss', lock);
    return () => el.removeEventListener('dismiss', lock);
  }, []);
  return (
    <ios-sheet ref={sheet} label="Open Budgets">
      <ios-nav-stack ref={nav}>
        <CloseButton />
        <ios-page heading="Open Budgets">
          <div className="ios-page-body">
            <BudgetChoices
              current={current}
              onPick={onPick}
              onChooseFolder={() => setFolders(['/'])}
              onCreate={() => setCreating(true)}
              onImport={() => setImporting(true)}
            />
          </div>
        </ios-page>
        {creating && <NewBudgetPage onCreated={onPick} />}
        {importing && (
          <ImportBudgetPages
            onImported={onPick}
            onOpenYnab4={() => setFolders(['/'])}
            onBusyChange={(busy) => {
              importBusy.current = busy;
            }}
          />
        )}
        {/* Last, over the Import page too: its YNAB 4 opens them, and Back goes to its choices. */}
        <FolderPages
          folders={folders}
          current={current}
          onPick={onPick}
          onOpen={(p) => setFolders((f) => [...f, p])}
          fromImport={importing}
        />
      </ios-nav-stack>
    </ios-sheet>
  );
}

function BudgetRow({
  name,
  detail,
  selected,
  onPick,
}: {
  name: string;
  detail: string | null;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className="ios-row budget-choice"
      aria-current={selected ? 'true' : undefined}
      onClick={onPick}
    >
      <span className="ios-row-text grow">
        <span className="ios-row-title">{name}</span>
        {detail && <span className="ios-row-subtitle">{detail}</span>}
      </span>
      {selected && <Check />}
    </button>
  );
}

/** One Dropbox folder, for budgets kept outside the YNAB folder. */
export function FolderChoices({
  path,
  current,
  fromImport,
  onPick,
  onOpen,
}: {
  path: string;
  current: string | null;
  /** Import's YNAB 4 opened the folders: they say what to do when the budget isn't among them. */
  fromImport: boolean;
  onPick: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const state = useChoices(path, attempt);

  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error')
    return (
      <Unavailable title="Can’t Open Folder" detail={state.message}>
        <button type="button" className="ios-empty-button" onClick={() => setAttempt((n) => n + 1)}>
          Try Again
        </button>
      </Unavailable>
    );
  if (!state.value.length)
    return (
      <Unavailable title="No Folders" detail={fromImport ? YNAB4_NOT_HERE : 'Budgets are folders made by YNAB4.'} />
    );
  return (
    <section className="ios-section">
      <div className="ios-group">
        {state.value.map((e) =>
          e.kind === 'budget' ? (
            <BudgetRow
              key={e.path}
              name={e.name}
              detail={null}
              selected={e.path === current}
              onPick={() => onPick(e.path)}
            />
          ) : (
            <button type="button" key={e.path} className="ios-row" onClick={() => onOpen(e.path)}>
              <FolderIcon />
              <span className="ios-row-label grow">{e.name}</span>
              <Chevron />
            </button>
          ),
        )}
      </div>
      {fromImport && <p className="ios-section-footer">{YNAB4_NOT_HERE}</p>}
    </section>
  );
}

export const folderHeading = (path: string) => (path === '/' ? 'Dropbox' : (path.split('/').at(-1) ?? ''));

/** The Dropbox account, and signing out of it; `busy` while what waits is synced first. */
export function AccountSection({
  email,
  busy = false,
  onSignOut,
}: {
  email: string;
  busy?: boolean;
  onSignOut: () => void;
}) {
  return (
    <section className="ios-section">
      <div className="ios-group">
        <button type="button" className="ios-row destructive" disabled={busy} onClick={onSignOut}>
          {busy ? 'Syncing…' : 'Sign Out of Dropbox'}
        </button>
      </div>
      {email && <p className="ios-section-footer">Signed in as {email}</p>}
    </section>
  );
}

/** The starter budget for `Budgets.start` to make when the folder has none, if the person asked for one (engine/prefs/starter.ts). */
export function starterFor(settings: Settings): FirstBudget | undefined {
  const starter = starterOf(settings);
  if (!starter.asked()) return undefined;
  const kept = settings.section(NEW_BUDGET_CHOICES.name, NEW_BUDGET_CHOICES.defaults).get();
  const budget = starterBudget(kept, navigator.language);
  return { budget, made: starter.made };
}

/**
 * The first screen after signing in, while the budget opens: the one edited last, or the starter budget when they asked
 * for one and the YNAB folder has none (Budgets.start). There is no list to choose from here; switching is the
 * Budget menu's, over the open budget. `problem` says why none could open, with Try Again.
 */
export function StartingScreen({
  problem,
  empty = false,
  email,
  onRetry,
  onSignOut,
}: {
  problem: string;
  empty?: boolean;
  email: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  if (empty) return <NoBudgetScreen email={email} onSignOut={onSignOut} />;
  return (
    <ios-nav-stack className="tab-stack picker-stack">
      <ios-page heading="Budget">
        <div className="ios-page-body">
          {problem ? (
            <>
              <Unavailable title="Can’t Open Your Budget" detail={problem}>
                <button type="button" className="ios-empty-button" onClick={onRetry}>
                  Try Again
                </button>
              </Unavailable>
              <AccountSection email={email} onSignOut={onSignOut} />
            </>
          ) : (
            <Spinner />
          )}
        </div>
      </ios-page>
    </ios-nav-stack>
  );
}

/**
 * Signed in with no budget in the YNAB folder: nothing was written for them. They import one, create one, open one kept
 * in another folder, or try the demo, which runs in this browser only.
 */
function NoBudgetScreen({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const budgets = useBudget();
  const { site } = useDevice();
  const nav = useRef<IosNavStack>(null);
  const [folders, setFolders] = useFolderPages(nav);
  const [creating, setCreating] = useCreatePage(nav);
  const importBusy = useRef(false);
  const [importing, setImporting] = useCreatePage(nav, 'import-budget', importBusy);
  const open = (path: string) => void budgets.open(path);
  return (
    <ios-nav-stack ref={nav} className="tab-stack picker-stack">
      <ios-page heading="Budget">
        <div className="ios-page-body">
          <BudgetChoices
            current={null}
            onPick={open}
            onChooseFolder={() => setFolders(['/'])}
            onCreate={() => setCreating(true)}
            onImport={() => setImporting(true)}
          />
          <section className="ios-section">
            <div className="ios-group">
              <a className="ios-row tinted" href={site.phone.demo}>
                <span className="ios-row-label grow">Try the Demo</span>
              </a>
            </div>
            <p className="ios-section-footer">
              The demo runs in this browser only. Nothing of it is written to your Dropbox.
            </p>
          </section>
          <AccountSection email={email} onSignOut={onSignOut} />
        </div>
      </ios-page>
      {creating && <NewBudgetPage onCreated={open} />}
      {importing && (
        <ImportBudgetPages
          onImported={open}
          onOpenYnab4={() => setFolders(['/'])}
          onBusyChange={(busy) => {
            importBusy.current = busy;
          }}
        />
      )}
      {/* Last, over the Import page too: its YNAB 4 opens them, and Back goes to its choices. */}
      <FolderPages
        folders={folders}
        current={null}
        onPick={open}
        onOpen={(p) => setFolders((f) => [...f, p])}
        fromImport={importing}
      />
    </ios-nav-stack>
  );
}

/** The Dropbox folders pushed on `nav`, outermost first; a folder swiped back drops off with the ones inside it. */
function useFolderPages(nav: RefObject<IosNavStack | null>) {
  const [folders, setFolders] = useState<string[]>([]);
  useElementEvent<{ page: HTMLElement }>(nav, 'pop', ({ page }) =>
    setFolders((f) => {
      const folder = page.dataset.folder;
      const i = folder === undefined ? -1 : f.indexOf(folder);
      return i < 0 ? f : f.slice(0, i);
    }),
  );
  return [folders, setFolders] as const;
}

/** Whether the New Budget page (or the one named `page`) is pushed on `nav`; swiping back drops it unless `locked`. */
function useCreatePage(nav: RefObject<IosNavStack | null>, name = 'new-budget', locked?: RefObject<boolean>) {
  const [creating, setCreating] = useState(false);
  useElementEvent<{ page: HTMLElement }>(nav, 'pop', ({ page }) => {
    if (page.dataset.page === name && !locked?.current) setCreating(false);
  });
  return [creating, setCreating] as const;
}

/** The New Budget page; `onCreated` opens the budget it made, as picking one does. */
export function NewBudgetPage({ onCreated }: { onCreated: (path: string) => void }) {
  return (
    <ios-page data-page="new-budget" heading={budgetEntry('new').heading}>
      <div className="ios-page-body">
        <NewBudgetForm onCreated={onCreated} />
      </div>
    </ios-page>
  );
}

/** A page for each folder of `folders`, for budgets kept outside the YNAB folder. */
function FolderPages({
  folders,
  current,
  fromImport,
  onPick,
  onOpen,
}: {
  folders: string[];
  current: string | null;
  fromImport: boolean;
  onPick: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  return (
    <>
      {folders.map((path) => (
        <ios-page key={path} data-folder={path} heading={folderHeading(path)}>
          <div className="ios-page-body">
            <FolderChoices path={path} current={current} fromImport={fromImport} onPick={onPick} onOpen={onOpen} />
          </div>
        </ios-page>
      ))}
    </>
  );
}

function Unavailable({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return (
    <div className="ios-empty" role="status">
      <FolderIcon large />
      <strong>{title}</strong>
      <span>{detail}</span>
      {children}
    </div>
  );
}

/** UIActivityIndicatorView (medium): eight spokes, stepping round. */
export function Spinner() {
  return (
    <div className="ios-spinner-wrap" role="progressbar" aria-label="Loading">
      <svg className="ios-spinner" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <rect
            key={i}
            x="9"
            y="1"
            width="2"
            height="5.5"
            rx="1"
            fill="currentColor"
            opacity={1 - i * 0.1}
            transform={`rotate(${-i * 45} 10 10)`}
          />
        ))}
      </svg>
    </div>
  );
}

export function Check() {
  return (
    <svg className="ios-check" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FolderIcon({ large }: { large?: boolean }) {
  const size = large ? 44 : 24;
  return (
    <svg
      className={large ? 'ios-empty-icon' : 'ios-row-icon folder-icon'}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <path
        d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2h7.4A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"
        fill="currentColor"
      />
    </svg>
  );
}
