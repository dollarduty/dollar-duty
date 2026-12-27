// Import a budget from new YNAB or Actual Budget, as pages (the desktop's is src/desktop/app/ImportBudget.tsx, in the same words):
// which app, its file or token, then a review that leads with whether the accounts match and keeps the rest a tap away. Import is offered only
// when every account comes out as YNAB has it; the engine checks that again before it writes (budgets.importBudget).
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  getPlan,
  type ImportFile,
  listPlans,
  NotNynabError,
  readImportFile,
  type YnabPlan,
} from '../../../engine/import';
import { NYNAB_IMPORT_WORDS as W } from '../../../engine/words/nynab-import';
import type { IosNavStack } from '../../kit';
import { Chevron } from './chevron';
import { Failure, words } from './import-parts';
import { ImportReviewPage } from './import-review';

const DEVELOPER_SETTINGS = 'https://app.ynab.com/settings/developer';
/** One of Import's pages. */
const Step = ({ name, heading, children }: { name: string; heading: string; children: ReactNode }) => (
  <ios-page data-page={name} heading={heading}>
    <div className="ios-page-body">{children}</div>
  </ios-page>
);

/**
 * Import's pages, for the navigation stack that shows them: which app, then its token or file, then the review, each
 * pushed over the last, so Back always goes one step. `onImported` is given the new budget's path, for the screen to open
 * as it opens any budget. `onOpenYnab4` shows Dropbox's folders: a YNAB 4 budget is opened from there, not imported.
 */
export function ImportBudgetPages({
  onImported,
  onOpenYnab4,
  onBusyChange,
}: {
  onImported: (path: string) => void;
  onOpenYnab4: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const first = useRef<HTMLElement>(null);
  const [app, setApp] = useState<'ynab' | 'actual' | null>(null);
  /** YNAB's plan from a file, over the token's page. */
  const [fromFile, setFromFile] = useState(false);
  const [token, setToken] = useState('');
  const [plans, setPlans] = useState<YnabPlan[] | null>(null);
  const [chosen, setChosen] = useState<ImportFile | null>(null);
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState('');
  /** The file chosen was a YNAB 4 budget: its message comes with the way to open one. */
  const [ynab4File, setYnab4File] = useState(false);
  /** Going back drops what was being read: a read that finishes after it opens nothing. */
  const reading = useRef(0);
  /** The budget is being written, so the review can't be left. */
  const writing = useRef(false);
  const fetchFn = (url: string, init: RequestInit) => fetch(url, init);
  const settle = () => {
    reading.current++;
    setBusy('');
    setFailure('');
    setYnab4File(false);
  };
  const open = (next: 'ynab' | 'actual') => {
    settle();
    setApp(next);
  };

  const left = useRef((_page: string | undefined) => {});
  left.current = (page) => {
    if (page === 'import-review') {
      if (!writing.current) setChosen(null);
      return;
    }
    if (page === 'import-file' && app === 'ynab') setFromFile(false);
    else if (page === 'import-plans') setPlans(null);
    else if (page === 'import-ynab' || page === 'import-file') {
      setApp(null);
      setToken('');
      setPlans(null);
    } else return;
    settle();
  };
  useEffect(() => {
    const stack = first.current?.parentElement;
    const pop = (e: Event) => left.current((e as CustomEvent<{ page: HTMLElement }>).detail.page.dataset.page);
    stack?.addEventListener('pop', pop);
    return () => stack?.removeEventListener('pop', pop);
  }, []);
  /** Goes back as the bar's Back does. */
  const back = () => (first.current?.parentElement as Partial<IosNavStack> | null)?.pop?.();

  const readFile = async (file: File | undefined) => {
    if (!file || busy) return;
    settle();
    const mine = reading.current;
    setBusy('file');
    try {
      const read = await readImportFile(new Uint8Array(await file.arrayBuffer()), file.name);
      if (mine === reading.current) setChosen(read);
    } catch (e) {
      if (mine !== reading.current) return;
      // YNAB's spreadsheet export can't be imported; the token is the way that can, so the screen goes there.
      if (e instanceof NotNynabError && e.spreadsheet) {
        setFromFile(false);
        setApp('ynab');
      }
      setYnab4File(e instanceof NotNynabError && e.ynab4);
      setFailure(words(e, 'The file could not be read.'));
    }
    setBusy('');
  };
  const readPlan = async (p: YnabPlan, using: string) => {
    settle();
    const mine = reading.current;
    setBusy(p.id);
    try {
      const plan = await getPlan(using, p.id, fetchFn);
      if (mine !== reading.current) return;
      // The token is needed for nothing more: it goes as soon as the plan is read, and the plans it listed with it.
      setToken('');
      setPlans(null);
      setChosen({ plan });
    } catch (e) {
      if (mine !== reading.current) return;
      setFailure(words(e, 'YNAB could not be reached.'));
    }
    setBusy('');
  };
  const findPlans = async (using: string) => {
    if (busy || !using) return;
    settle();
    const mine = reading.current;
    setBusy('plans');
    try {
      const found = await listPlans(using, fetchFn);
      if (mine !== reading.current) return;
      setPlans(found);
      // With one plan there is nothing to choose.
      if (found.length === 1) return void readPlan(found[0], using);
    } catch (e) {
      if (mine !== reading.current) return;
      setFailure(words(e, 'YNAB could not be reached.'));
    }
    setBusy('');
  };

  const failed = failure && <Failure>{failure}</Failure>;
  const choosing = (plans?.length ?? 0) > 1;
  const filing = app === 'actual' || fromFile;
  const fileStep = app === 'actual' ? 'actual' : 'file';

  return (
    <>
      <ios-page data-page="import-budget" heading={W.title} ref={first}>
        <div className="ios-page-body">
          <section className="ios-section">
            <h3 className="ios-section-header">{W.lead}</h3>
            <div className="ios-group">
              {(['ynab', 'actual', 'ynab4'] as const).map((k) => (
                <button
                  type="button"
                  key={k}
                  className="ios-row"
                  onClick={() => (k === 'ynab4' ? onOpenYnab4() : open(k))}
                >
                  <span className="ios-row-text grow">
                    <span className="ios-row-title">{W.sources[k].title}</span>
                    <span className="ios-row-subtitle">{W.sources[k].note}</span>
                  </span>
                  <Chevron />
                </button>
              ))}
            </div>
          </section>
        </div>
      </ios-page>
      {app === 'ynab' && (
        <Step name="import-ynab" heading={W.step.ynab}>
          <section className="ios-section">
            <ol className="ios-install-steps">
              <li>
                {W.steps.openBefore}
                <a href={DEVELOPER_SETTINGS} target="_blank" rel="noreferrer noopener">
                  {W.steps.developerSettings}
                </a>
                {W.steps.openAfter}
              </li>
              <li>{W.steps.newToken}</li>
              <li>{W.steps.copyToken}</li>
            </ol>
          </section>
          <section className="ios-section">
            <div className="ios-group">
              <label className="ios-row">
                <input
                  className="ios-field"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={W.tokenLabel}
                  placeholder={W.tokenPlaceholder}
                  value={token}
                  disabled={busy !== ''}
                  onInput={(e) => setToken(e.currentTarget.value)}
                  onPaste={(e) => {
                    // A pasted token is a whole one: go straight on with it.
                    const pasted = e.clipboardData?.getData('text').trim();
                    if (!pasted || token) return;
                    e.preventDefault();
                    setToken(pasted);
                    void findPlans(pasted);
                  }}
                />
              </label>
              <button
                type="button"
                className="ios-row tinted"
                disabled={busy !== '' || !token.trim()}
                onClick={() => void findPlans(token.trim())}
              >
                <span className="ios-row-label grow">{busy ? W.reading : W.findPlans}</span>
              </button>
            </div>
            <p className="ios-section-footer">{plans?.length === 0 ? W.noPlans : W.tokenNote}</p>
          </section>
          {!filing && !choosing && failed}
          <section className="ios-section">
            <div className="ios-group">
              <button
                type="button"
                className="ios-row tinted"
                disabled={busy !== ''}
                onClick={() => {
                  settle();
                  setFromFile(true);
                }}
              >
                <span className="ios-row-label grow">{W.useFile}</span>
              </button>
            </div>
          </section>
        </Step>
      )}
      {plans && choosing && (
        <Step name="import-plans" heading={W.choosePlan}>
          <section className="ios-section">
            <div className="ios-group">
              {plans.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className="ios-row"
                  disabled={busy !== ''}
                  onClick={() => void readPlan(p, token.trim())}
                >
                  <span className="ios-row-text grow">
                    <span className="ios-row-title">{p.name}</span>
                    {p.lastModified && (
                      <span className="ios-row-subtitle">
                        {W.changed(new Date(p.lastModified).toLocaleDateString())}
                      </span>
                    )}
                  </span>
                  {busy === p.id ? <span className="ios-row-label">{W.reading}</span> : <Chevron />}
                </button>
              ))}
            </div>
          </section>
          {failed}
        </Step>
      )}
      {filing && (
        <Step name="import-file" heading={W.step[fileStep]}>
          <section className="ios-section">
            <div className="ios-group">
              <label className="ios-row tinted">
                <span className="ios-row-label grow">{busy === 'file' ? W.reading : W.chooseFile}</span>
                <input
                  className="ios-overlay-select"
                  type="file"
                  accept=".json,application/json,.zip,.csv"
                  aria-label={W.chooseFile}
                  disabled={busy !== ''}
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    // Cleared, so picking the same file again after a problem reads it again.
                    e.currentTarget.value = '';
                    void readFile(file);
                  }}
                />
              </label>
            </div>
            <p className="ios-section-footer">{W.fileHelp[fileStep]}</p>
          </section>
          {failure && ynab4File ? (
            <section className="ios-section">
              <p className="ios-section-footer" role="alert">
                {failure}
              </p>
              <div className="ios-group">
                <button type="button" className="ios-row tinted" onClick={onOpenYnab4}>
                  <span className="ios-row-label grow">{W.openYnab4}</span>
                </button>
              </div>
            </section>
          ) : (
            failed
          )}
        </Step>
      )}
      {chosen && (
        <Step name="import-review" heading={W.title}>
          <ImportReviewPage
            file={chosen}
            onBack={back}
            onImported={onImported}
            onBusyChange={(now) => {
              writing.current = now;
              onBusyChange?.(now);
            }}
          />
        </Step>
      )}
    </>
  );
}
