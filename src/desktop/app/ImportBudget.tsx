// Import a budget from new YNAB or Actual Budget (src/engine/import): its export file, or the plan read with the
// person's YNAB token.
// Three short steps: which app, its file or token, then a review. The review leads with whether the accounts match and
// asks its one question; the rest (each account, what YNAB 4 has no place for, where To be Budgeted will differ) is a
// row each, with its count in sight and its details a click away. Import is offered only when every account comes
// out as YNAB has it; the engine checks that again before it writes (budgets.importBudget).
import { useRef, useState } from 'react';
import { getPlan, type ImportFile, listPlans, NotNynabError, readImportFile, type YnabPlan } from '../../engine/import';
import { NYNAB_IMPORT_WORDS as W } from '../../engine/words/nynab-import';
import { Button } from '../kit';
import { Back, Failure, Sheet, words } from './import-parts';
import { ImportReviewCard } from './ImportReview';

const DEVELOPER_SETTINGS = 'https://app.ynab.com/settings/developer';

/** `onOpenYnab4` shows Dropbox's folders: a YNAB 4 budget is opened from there, not imported. */
export function ImportBudget({
  onCancel,
  onOpenYnab4,
  onBusyChange,
}: {
  onCancel: () => void;
  onOpenYnab4: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [source, setSource] = useState<ImportFile | null>(null);
  return source ? (
    <ImportReviewCard file={source} onBack={() => setSource(null)} onCancel={onCancel} onBusyChange={onBusyChange} />
  ) : (
    <ChooseSource onChosen={setSource} onOpenYnab4={onOpenYnab4} onCancel={onCancel} />
  );
}

type Step = 'source' | 'ynab' | 'file' | 'actual';

/** Where the budget comes from, one app at a time: the plan read from YNAB with a token, or an exported file. */
function ChooseSource({
  onChosen,
  onOpenYnab4,
  onCancel,
}: {
  onChosen: (file: ImportFile) => void;
  onOpenYnab4: () => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState<Step>('source');
  const [token, setToken] = useState('');
  const [plans, setPlans] = useState<YnabPlan[] | null>(null);
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState('');
  /** The file chosen was a YNAB 4 budget: its message comes with the way to open one. */
  const [ynab4File, setYnab4File] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const fetchFn = (url: string, init: RequestInit) => fetch(url, init);
  const go = (next: Step) => {
    setFailure('');
    setPlans(null);
    setToken('');
    setStep(next);
  };

  const readFile = async (file: File | undefined) => {
    if (!file || busy) return;
    setFailure('');
    setYnab4File(false);
    setBusy('file');
    try {
      onChosen(await readImportFile(new Uint8Array(await file.arrayBuffer()), file.name));
    } catch (e) {
      // YNAB's spreadsheet export can't be imported; the token is the way that can, so the screen goes there.
      if (e instanceof NotNynabError && e.spreadsheet) setStep('ynab');
      setYnab4File(e instanceof NotNynabError && e.ynab4);
      setFailure(words(e, 'The file could not be read.'));
      setBusy('');
    }
  };
  const readPlan = async (p: YnabPlan, using: string) => {
    setFailure('');
    setBusy(p.id);
    try {
      const b = await getPlan(using, p.id, fetchFn);
      // The token is needed for nothing more: it goes as soon as the plan is read.
      setToken('');
      onChosen({ plan: b });
    } catch (e) {
      setFailure(words(e, 'YNAB could not be reached.'));
      setBusy('');
    }
  };
  const findPlans = async (using: string) => {
    if (busy || !using) return;
    setFailure('');
    setBusy('plans');
    try {
      const found = await listPlans(using, fetchFn);
      setPlans(found);
      // With one plan there is nothing to choose.
      if (found.length === 1) return void readPlan(found[0], using);
    } catch (e) {
      setFailure(words(e, 'YNAB could not be reached.'));
    }
    setBusy('');
  };

  if (step === 'source')
    return (
      <Sheet heading={W.title} footer={<Button onPress={onCancel}>Cancel</Button>}>
        <p>{W.lead}</p>
        <div className="dd-choices">
          {(['ynab', 'actual', 'ynab4'] as const).map((k) => (
            <button key={k} type="button" className="dd-choice" onClick={() => (k === 'ynab4' ? onOpenYnab4() : go(k))}>
              <span className="dd-choice-name">{W.sources[k].title}</span>
              <span className="dd-choice-note">{W.sources[k].note}</span>
              <span className="dd-choice-meta">
                <span className="dd-choice-arrow">›</span>
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    );

  const back = <Back onPress={() => (plans?.length ? setPlans(null) : go(step === 'file' ? 'ynab' : 'source'))} />;
  const cancel = <Button onPress={onCancel}>Cancel</Button>;

  if (step === 'file' || step === 'actual')
    return (
      <Sheet
        heading={W.step[step]}
        footer={
          <>
            {back}
            {cancel}
          </>
        }
      >
        <p>{W.fileHelp[step]}</p>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut for the button inside */}
        <div
          className="dd-drop"
          data-over={over ? '' : undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void readFile(e.dataTransfer.files[0]);
          }}
        >
          <Button isDisabled={busy !== ''} onPress={() => picker.current?.click()}>
            {busy === 'file' ? W.reading : W.chooseFile}
          </Button>
          <span>{W.dropFile}</span>
          <input
            ref={picker}
            hidden
            type="file"
            accept=".json,application/json,.zip,.csv"
            aria-label={W.chooseFile}
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Cleared, so picking the same file again after a problem reads it again.
              e.target.value = '';
              void readFile(file);
            }}
          />
        </div>
        {failure && ynab4File ? (
          <>
            <p className="dd-import-problem" role="alert">
              {failure}
            </p>
            <Button style={{ alignSelf: 'flex-start' }} onPress={onOpenYnab4}>
              {W.openYnab4}
            </Button>
          </>
        ) : (
          failure && <Failure>{failure}</Failure>
        )}
      </Sheet>
    );

  if (plans?.length)
    return (
      <Sheet
        heading={W.choosePlan}
        footer={
          <>
            {back}
            {cancel}
          </>
        }
      >
        <div className="dd-choices">
          {plans.map((p) => (
            <button
              key={p.id}
              type="button"
              className="dd-choice"
              data-opening={busy === p.id ? '' : undefined}
              disabled={busy !== ''}
              onClick={() => void readPlan(p, token.trim())}
            >
              <span className="dd-choice-name">{p.name}</span>
              {p.lastModified && (
                <span className="dd-choice-note">{W.changed(new Date(p.lastModified).toLocaleDateString())}</span>
              )}
              <span className="dd-choice-meta">
                {busy === p.id ? (
                  <span className="dd-spin" aria-hidden="true" />
                ) : (
                  <span className="dd-choice-arrow">›</span>
                )}
              </span>
            </button>
          ))}
        </div>
        {failure && <Failure>{failure}</Failure>}
      </Sheet>
    );

  return (
    <Sheet
      heading={W.step.ynab}
      onSubmit={() => void findPlans(token.trim())}
      footer={
        <>
          {back}
          {cancel}
          <Button variant="primary" type="submit" isDisabled={busy !== '' || !token.trim()}>
            {busy ? W.reading : W.findPlans}
          </Button>
        </>
      }
    >
      <ol className="dd-steps">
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
      <input
        className="k-field"
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label={W.tokenLabel}
        placeholder={W.tokenPlaceholder}
        value={token}
        disabled={busy !== ''}
        onChange={(e) => setToken(e.target.value)}
        onPaste={(e) => {
          // A pasted token is a whole one: go straight on with it.
          const pasted = e.clipboardData.getData('text').trim();
          if (!pasted || token) return;
          e.preventDefault();
          setToken(pasted);
          void findPlans(pasted);
        }}
      />
      <p className="dd-import-quiet">{W.tokenNote}</p>
      {plans?.length === 0 && <p>{W.noPlans}</p>}
      {failure && <Failure>{failure}</Failure>}
      <button type="button" className="dd-text-button" disabled={busy !== ''} onClick={() => go('file')}>
        {W.useFile}
      </button>
    </Sheet>
  );
}
