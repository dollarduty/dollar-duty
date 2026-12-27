// The last of Import's pages: the review, which leads with whether the accounts match and keeps the rest a tap away, then
// the import's own progress. What it knows and does is engine/import/review.ts, which the desktop draws too.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { ACCOUNT_TYPES, type AccountType, RULES_WORDS } from '../../../engine/budget/model';
import { TYPE_NAMES } from '../../../engine/budget/changes';
import { usualFormats } from '../../../engine/edit';
import {
  actualAccountType,
  type Converted,
  createImportReview,
  type ImportFile,
  type ImportFormats,
  type ImportReview,
} from '../../../engine/import';
import { importWordsFor, NYNAB_IMPORT_WORDS as W } from '../../../engine/words/nynab-import';
import { useBudget, useDevice } from '../../context';
import { SelectRow } from '../../kit';
import { FormatRows } from './format-rows';
import { Disclosure, Failure, ImportProgressView, words } from './import-parts';
import { importTourStore } from './import-tour-store';

/** A money figure kept whole, its sign where it belongs, in a right-to-left page too. */
const figure = {
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  unicodeBidi: 'isolate',
  direction: 'ltr',
} as const;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** What the import would make, and Import when every account comes out as the source has it. */
export function ImportReviewPage({
  file,
  onBack,
  onImported,
  onBusyChange,
}: {
  file: ImportFile;
  onBack: () => void;
  onImported: (path: string) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const budgets = useBudget();
  const { settings } = useDevice();
  const review = useMemo(() => createImportReview(file, today(), navigator.language), [file]);
  const state = useSyncExternalStore(review.subscribe, review.get);
  useEffect(() => review.start(), [review]);
  // Leaving in any way frees the page it is in.
  const busyChange = useRef(onBusyChange);
  busyChange.current = onBusyChange;
  useEffect(() => () => busyChange.current?.(false), []);
  const { source } = review;
  const { formats, shown, importing } = state;
  const P = importWordsFor(source.from?.app);

  if (!formats)
    return (
      <section className="ios-section">
        <p className="ios-section-footer" role="alert">
          {W.preview.currencyUnsupported(review.iso())}
        </p>
      </section>
    );

  const cancel = () => {
    review.stop();
    onBack();
  };
  const doImport = () =>
    void review.run({
      write: budgets.importBudget,
      onWriting: (writing) => onBusyChange?.(writing),
      open: (path, { report }) => {
        // The short note that explains the differences shows on the Budget tab; on new YNAB's rules the numbers match, so there is nothing to explain.
        if (state.rules === 'ynab4')
          importTourStore(settings).keep(path, {
            ...(source.from && { app: source.from.app }),
            accounts: report.accounts.length,
            walks: report.walks,
          });
        onImported(path);
      },
    });

  if (importing) {
    const { phase, progress } = importing;
    const writing = phase !== 'converting';
    const message = phase === 'writing' ? W.progress.writing : phase === 'opening' ? W.progress.opening : undefined;
    return (
      <>
        <section className="ios-section">
          <ImportProgressView progress={progress} message={message} />
          <p className="ios-section-footer">{writing ? P.keepOpen : W.progress.nothingYet}</p>
        </section>
        {!writing && (
          <section className="ios-section">
            <div className="ios-group">
              <button type="button" className="ios-row" onClick={cancel}>
                <span className="ios-row-label grow">Cancel</span>
              </button>
            </div>
          </section>
        )}
      </>
    );
  }

  if (state.error !== null) return <Failure>{words(state.error, 'The budget could not be read.')}</Failure>;
  if (!shown)
    return (
      <section className="ios-section">
        <ImportProgressView progress={state.progress} />
        <p className="ios-section-footer">{W.progress.nothingYet}</p>
      </section>
    );
  return <Review file={file} review={review} formats={formats} shown={shown} onImport={doImport} />;
}

interface ReviewProps {
  file: ImportFile;
  review: ImportReview;
  formats: ImportFormats;
  shown: Converted;
}

/** The source's money, and this budget's, in the formats chosen. */
const moneyIn = (review: ImportReview, formats: ImportFormats) => {
  const currency = review.currency(formats);
  return (n: number) => (
    <span className="money" style={figure}>
      {currency.format(currency.sign(n) === 0 ? 0 : n)}
    </span>
  );
};
const differingIn = (shown: Converted) => shown.report.accounts.filter((a) => !a.ok).length;

function Review({ file, review, formats, shown, onImport }: ReviewProps & { onImport: () => void }) {
  const state = review.get();
  const { name } = state;
  const P = importWordsFor(review.source.from?.app);
  const nameProblem = review.nameProblem();
  const c = shown.report.counts;
  const differing = differingIn(shown);
  const problems = state.made?.report.problems ?? [];
  return (
    <>
      <section className="ios-section">
        <h3 className="ios-section-header">{W.preview.name}</h3>
        <div className="ios-group">
          <label className="ios-row">
            <input
              className="ios-field"
              value={name}
              aria-label="Budget name"
              enterKeyHint="done"
              autoComplete="off"
              onInput={(e) => review.setName(e.currentTarget.value)}
            />
          </label>
        </div>
        {nameProblem && name !== '' ? (
          <p className="ios-section-footer" role="alert">
            {nameProblem}.
          </p>
        ) : (
          problems.length === 0 &&
          differing === 0 && (
            <p className="ios-section-footer">
              {P.match(c.accounts)}. {W.preview.brings(c)}
            </p>
          )
        )}
      </section>

      {problems.length > 0 && (
        <section className="ios-section">
          <h3 className="ios-section-header">{W.preview.problems}</h3>
          {problems.map((p) => (
            <p key={p} className="ios-section-footer" role="alert">
              {p}
            </p>
          ))}
          {state.instead && (
            <>
              <p className="ios-section-footer">{RULES_WORDS.importInstead.lead}</p>
              <div className="ios-group">
                <button type="button" className="ios-row tinted" onClick={() => review.setRules('ynab4')}>
                  <span className="ios-row-label grow">{RULES_WORDS.importInstead.button}</span>
                </button>
              </div>
            </>
          )}
        </section>
      )}

      <section className="ios-section">
        <div className="ios-group">
          <AccountsRow file={file} review={review} formats={formats} shown={shown} />
          <DifferenceRows file={file} review={review} formats={formats} shown={shown} />
        </div>
      </section>

      {/* Actual may name no currency: any can be chosen for it. */}
      <FormatRows
        heading={W.preview.formatsRow}
        formats={state.look ? { ...formats, look: state.look } : usualFormats(formats)}
        onChange={review.setFormats}
        currency={Boolean(file.actual)}
      />

      {state.failure !== null && <Failure>{words(state.failure, 'The budget could not be imported.')}</Failure>}
      <section className="ios-section">
        <div className="ios-group">
          <button type="button" className="ios-row tinted" disabled={!review.ready()} onClick={() => onImport()}>
            <span className="ios-row-label grow">
              {!state.made && !state.error ? W.preview.checking : W.preview.importButton}
            </span>
          </button>
        </div>
        <p className="ios-section-footer">{P.footer}</p>
      </section>
    </>
  );
}

/** Each account's balances, the source's beside this budget's. Actual doesn't say what type an account is, so its accounts are open to be checked. */
function AccountsRow({ file, review, formats, shown: { report } }: ReviewProps) {
  const state = review.get();
  const money = moneyIn(review, formats);
  const c = report.counts;
  const differing = report.accounts.filter((a) => !a.ok).length;
  return (
    <Disclosure
      title={W.preview.accountsRow}
      value={differing ? W.preview.accountsDiffer(differing) : W.preview.accountsSame(c.accounts)}
      open={Boolean(file.actual) || differing > 0}
    >
      {file.actual && <p className="import-line">{W.preview.typesNote}</p>}
      {report.accounts.map((a, i) => {
        // The report lists the accounts in the export's order.
        const actual = file.actual?.accounts[i];
        const type = actual && (state.types[actual.id] ?? actualAccountType(actual.offBudget));
        return (
          <div key={a.name}>
            <p className="import-line">
              <strong>{a.name}</strong>
              {!a.ok && ` · ${W.preview.differs}`}
              <br />
              {W.preview.cleared} {money(a.source.cleared)}
              {a.ours.cleared !== a.source.cleared && (
                <>
                  {' '}
                  ({W.preview.here} {money(a.ours.cleared)})
                </>
              )}{' '}
              · {W.preview.uncleared} {money(a.source.uncleared)}
              {a.ours.uncleared !== a.source.uncleared && (
                <>
                  {' '}
                  ({W.preview.here} {money(a.ours.uncleared)})
                </>
              )}{' '}
              ·{' '}
              {a.source.transactions === a.ours.transactions
                ? a.ours.transactions
                : `${a.ours.transactions} of ${a.source.transactions}`}{' '}
              {a.source.transactions === 1 ? 'transaction' : 'transactions'}
            </p>
            {actual && type && (
              <SelectRow
                label={a.name}
                value={type}
                shown={TYPE_NAMES[type]}
                onChange={(v) => review.setType(actual.id, v as AccountType)}
              >
                {(Object.keys(ACCOUNT_TYPES) as AccountType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_NAMES[t]}
                  </option>
                ))}
              </SelectRow>
            )}
          </div>
        );
      })}
    </Disclosure>
  );
}

/** What is left out, what changes, and which figures differ. What a choice changes shows only once it is converted for that choice. */
function DifferenceRows({ review, formats, shown }: ReviewProps) {
  const P = importWordsFor(review.source.from?.app);
  const settled = review.get().made?.report;
  if (!settled) return null;
  const money = moneyIn(review, formats);
  const c = shown.report.counts;
  const lines = (list: string[]) =>
    list.map((d) => (
      <p key={d} className="import-line">
        {d}
      </p>
    ));
  const pair = (name: string, theirs: number, ours: number) => (
    <p key={name} className="import-line">
      {name}: {P.app} {money(theirs)}, {W.preview.here} {money(ours)}
    </p>
  );

  return (
    <>
      {settled.dropped.length > 0 && (
        <Disclosure title={W.preview.droppedRow} value={W.preview.kinds(settled.dropped.length)}>
          {lines([`${W.preview.dropped}:`, ...settled.dropped])}
        </Disclosure>
      )}
      {settled.changed.length > 0 && (
        <Disclosure title={W.preview.changedRow} value={W.preview.kinds(settled.changed.length)}>
          {lines(settled.changed)}
        </Disclosure>
      )}
      {(settled.months.length > 0 || settled.categories.length > 0) && (
        <Disclosure
          title={P.differsRow}
          value={
            settled.months.length
              ? W.preview.monthsDiffer(settled.months.length, c.months)
              : W.preview.categoriesDiffer(settled.categories.length)
          }
        >
          {lines([
            `${P.differenceTitle(settled.months.length, c.months, settled.categories.length)}.`,
            P.differenceBody,
          ])}
          {settled.months.map((m) => pair(m.month, m.source, m.ours))}
          {settled.categories.map((k) => pair(`${k.name} (${k.month})`, k.source, k.ours))}
        </Disclosure>
      )}
    </>
  );
}
