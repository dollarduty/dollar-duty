// Import's last step: the review, which leads with whether the accounts match, then the import's own progress. What it
// knows and does is engine/import/review.ts, which the phone draws too.
import { type CSSProperties, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { ACCOUNT_TYPES, type AccountType, RULES_WORDS } from '../../engine/budget/model';
import { TYPE_NAMES } from '../../engine/budget/changes';
import { usualFormats } from '../../engine/edit';
import {
  actualAccountType,
  type Converted,
  createImportReview,
  type ImportFile,
  type ImportFormats,
  type ImportReview,
  nynabName,
} from '../../engine/import';
import { importWordsFor, NYNAB_IMPORT_WORDS as W } from '../../engine/words/nynab-import';
import { useBudgets } from '../data/context';
import { Button, Icon, TextField } from '../kit';
import { FieldSelect, FormatFields, Labelled } from './FormatFields';
import { Back, Failure, ImportProgressView, Row, Sheet, words } from './import-parts';
import { keepTour } from './import-tour-store';

/** A money figure kept whole, its sign where it belongs, in a right-to-left page too. */
const figure: CSSProperties = {
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  unicodeBidi: 'isolate',
  direction: 'ltr',
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The amount that shows how money will be written. */
const SAMPLE = 1_234.56;

/** What the import would make, and Import when every account comes out as the source has it. */
export function ImportReviewCard({
  file,
  onBack,
  onCancel,
  onBusyChange,
}: {
  file: ImportFile;
  onBack: () => void;
  onCancel: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const budgets = useBudgets();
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
      <Sheet
        heading={W.title}
        footer={
          <>
            <Back onPress={onBack} />
            <Button onPress={onCancel}>Cancel</Button>
          </>
        }
      >
        <p className="dd-import-problem" role="alert">
          {W.preview.currencyUnsupported(review.iso())}
        </p>
      </Sheet>
    );

  const leave = (then: () => void) => () => {
    review.stop();
    then();
  };
  const cancel = leave(onCancel);
  const goBack = leave(onBack);
  const heading = W.preview.heading(nynabName(source));
  const doImport = () =>
    void review.run({
      write: budgets.importBudget,
      onWriting: (writing) => onBusyChange?.(writing),
      open: async (path, { report }) => {
        // The tour that walks YNAB's Ready to Assign to Available to Budget shows when the budget first opens; on new
        // YNAB's rules the two are the same, so there is nothing to walk.
        if (state.rules === 'ynab4')
          keepTour(path, {
            ...(source.from && { app: source.from.app }),
            accounts: report.accounts.length,
            walks: report.walks,
          });
        await budgets.open(path);
      },
    });

  if (importing) {
    const { phase, progress } = importing;
    const writing = phase !== 'converting';
    const message = phase === 'writing' ? W.progress.writing : phase === 'opening' ? W.progress.opening : undefined;
    return (
      <Sheet heading={heading} footer={!writing && <Button onPress={cancel}>Cancel</Button>}>
        <ImportProgressView progress={progress} message={message} />
        <p className="dd-import-quiet">{writing ? P.keepOpen : W.progress.nothingYet}</p>
      </Sheet>
    );
  }

  if (state.error !== null || !shown)
    return (
      <Sheet
        heading={heading}
        footer={
          <>
            <Back onPress={goBack} />
            <Button onPress={cancel}>Cancel</Button>
          </>
        }
      >
        {state.error !== null ? (
          <Failure>{words(state.error, 'The budget could not be read.')}</Failure>
        ) : (
          <>
            <ImportProgressView progress={state.progress} />
            <p className="dd-import-quiet">{W.progress.nothingYet}</p>
          </>
        )}
      </Sheet>
    );

  const converting = !state.made;
  return (
    <Sheet
      heading={heading}
      onSubmit={doImport}
      footer={
        <>
          <Back onPress={goBack} />
          <Button onPress={cancel}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!review.ready()}>
            {converting ? W.preview.checking : W.preview.importButton}
          </Button>
        </>
      }
    >
      <Verdict review={review} shown={shown} />
      <NameField review={review} />
      <div className="dd-import-rows">
        <AccountsRow file={file} review={review} formats={formats} shown={shown} />
        <Row title={W.preview.formatsRow} value={amountsIn(review, formats)(SAMPLE)}>
          {/* Actual may name no currency: any can be chosen for it. */}
          <FormatFields
            formats={state.look ? { ...formats, look: state.look } : usualFormats(formats)}
            onChange={review.setFormats}
            currency={Boolean(file.actual)}
          />
        </Row>
        <DifferenceRows review={review} formats={formats} shown={shown} />
      </div>

      {state.failure !== null ? (
        <Failure>{words(state.failure, 'The budget could not be imported.')}</Failure>
      ) : (
        <p className="dd-import-quiet">{P.footer}</p>
      )}
    </Sheet>
  );
}

/** Amounts in the formats chosen. */
const amountsIn = (review: ImportReview, formats: ImportFormats) => {
  const currency = review.currency(formats);
  return (n: number) => <span style={figure}>{currency.format(currency.sign(n) === 0 ? 0 : n)}</span>;
};

/** Whether the accounts match, or why it can't be imported, with YNAB 4's numbers offered where they would do. */
function Verdict({ review, shown }: { review: ImportReview; shown: Converted }) {
  const state = review.get();
  const P = importWordsFor(review.source.from?.app);
  const c = shown.report.counts;
  const differing = shown.report.accounts.filter((a) => !a.ok).length;
  const problems = state.made?.report.problems ?? [];
  return (
    <>
      {problems.length > 0 ? (
        <div className="dd-import-problem" role="alert">
          <strong>{W.preview.problems}</strong>
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      ) : (
        differing === 0 && (
          <div className="dd-import-verdict">
            <Icon name="check-circle" size={18} />
            <span>
              <strong>{P.match(c.accounts)}</strong>
              <span className="dd-import-quiet">{W.preview.brings(c)}</span>
            </span>
          </div>
        )
      )}
      {state.instead && (
        <div>
          <p>{RULES_WORDS.importInstead.lead}</p>
          <Button onPress={() => review.setRules('ynab4')}>{RULES_WORDS.importInstead.button}</Button>
        </div>
      )}
    </>
  );
}

function NameField({ review }: { review: ImportReview }) {
  const { name } = review.get();
  const nameProblem = review.nameProblem();
  return (
    <div className="dd-fields">
      <Labelled label={W.preview.name}>{(id) => <TextField id={id} value={name} onChange={review.setName} />}</Labelled>
      {nameProblem && name !== '' && (
        <p className="dd-field-note" data-problem role="alert">
          {nameProblem}.
        </p>
      )}
    </div>
  );
}

/** Each account's balances, the source's beside this budget's. Actual doesn't say what type an account is, so its accounts are open to be checked. */
function AccountsRow({
  file,
  review,
  formats,
  shown: { report },
}: {
  file: ImportFile;
  review: ImportReview;
  formats: ImportFormats;
  shown: Converted;
}) {
  const state = review.get();
  const amount = amountsIn(review, formats);
  const c = report.counts;
  const differing = report.accounts.filter((a) => !a.ok).length;
  // Each figure is the source app's; where this budget's would differ, it is shown under it.
  const here = (theirs: number, ours: number) => (
    <>
      {amount(theirs)}
      {ours !== theirs && (
        <div>
          {W.preview.here} {amount(ours)}
        </div>
      )}
    </>
  );
  return (
    <Row
      title={W.preview.accountsRow}
      value={differing ? W.preview.accountsDiffer(differing) : W.preview.accountsSame(c.accounts)}
      open={Boolean(file.actual) || differing > 0}
    >
      {file.actual && <p className="dd-import-quiet">{W.preview.typesNote}</p>}
      <table>
        <thead>
          <tr>
            <th>{W.preview.account}</th>
            <th>{W.preview.cleared}</th>
            <th>{W.preview.uncleared}</th>
            <th>{W.preview.transactions}</th>
          </tr>
        </thead>
        <tbody>
          {report.accounts.map((a, i) => {
            // The report lists the accounts in the export's order.
            const actual = file.actual?.accounts[i];
            return (
              <tr key={a.name} data-differs={a.ok ? undefined : ''}>
                <td>
                  {a.name}
                  {!a.ok && <div>{W.preview.differs}</div>}
                  {actual && (
                    <FieldSelect<AccountType>
                      label={W.preview.typeOf(a.name)}
                      value={state.types[actual.id] ?? actualAccountType(actual.offBudget)}
                      options={(Object.keys(ACCOUNT_TYPES) as AccountType[]).map((t) => ({
                        value: t,
                        label: TYPE_NAMES[t],
                      }))}
                      onChange={(t) => review.setType(actual.id, t)}
                    />
                  )}
                </td>
                <td>{here(a.source.cleared, a.ours.cleared)}</td>
                <td>{here(a.source.uncleared, a.ours.uncleared)}</td>
                <td>
                  {a.source.transactions === a.ours.transactions
                    ? a.ours.transactions
                    : `${a.ours.transactions} of ${a.source.transactions}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Row>
  );
}

/** What is left out, what changes, and which figures differ. What a choice changes shows only once it is converted for that choice. */
function DifferenceRows({
  review,
  formats,
  shown,
}: {
  review: ImportReview;
  formats: ImportFormats;
  shown: Converted;
}) {
  const P = importWordsFor(review.source.from?.app);
  const settled = review.get().made?.report;
  if (!settled) return null;
  const amount = amountsIn(review, formats);
  const c = shown.report.counts;
  const list = (lines: string[]) => (
    <ul>
      {lines.map((d) => (
        <li key={d}>{d}</li>
      ))}
    </ul>
  );

  return (
    <>
      {settled.dropped.length > 0 && (
        <Row title={W.preview.droppedRow} value={W.preview.kinds(settled.dropped.length)}>
          <p className="dd-import-quiet">{W.preview.dropped}</p>
          {list(settled.dropped)}
        </Row>
      )}
      {settled.changed.length > 0 && (
        <Row title={W.preview.changedRow} value={W.preview.kinds(settled.changed.length)}>
          {list(settled.changed)}
        </Row>
      )}
      {(settled.months.length > 0 || settled.categories.length > 0) && (
        <Row
          title={P.differsRow}
          value={
            settled.months.length
              ? W.preview.monthsDiffer(settled.months.length, c.months)
              : W.preview.categoriesDiffer(settled.categories.length)
          }
        >
          <p>{P.differenceTitle(settled.months.length, c.months, settled.categories.length)}.</p>
          <p className="dd-import-quiet">{P.differenceBody}</p>
          <table>
            <thead>
              <tr>
                <th />
                <th>{P.app}</th>
                <th>{W.preview.hereColumn}</th>
              </tr>
            </thead>
            <tbody>
              {settled.months.map((m) => (
                <tr key={m.month}>
                  <td>{m.month}</td>
                  <td>{amount(m.source)}</td>
                  <td>{amount(m.ours)}</td>
                </tr>
              ))}
              {settled.categories.map((k) => (
                <tr key={`${k.name} ${k.month}`}>
                  <td>
                    {k.name} ({k.month})
                  </td>
                  <td>{amount(k.source)}</td>
                  <td>{amount(k.ours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Row>
      )}
    </>
  );
}
