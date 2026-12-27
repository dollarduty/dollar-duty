// Desktop's File → Export: CSV of the transactions and the budget, QIF of each account,
// or from the Budget screen the budget alone, with "Export current register view only" where a register is searched.
// The files go where desktop puts them, the Exports folder beside the budget in Dropbox; Share… hands them on as well,
// and is the way out when Dropbox can't be reached.
import { useRef, useState } from 'react';
import type { ExportFile, ExportKind, ExportView } from '../../../engine/budget/reports';
import type { OpenBudget } from '../../../engine/budget/session';
import { type IosSheet, Section, shareFiles, useElementEvent, CloseButton } from '../../kit';
import { failureWords } from '../../../engine/words/problem';

const CHOICES: { kind: ExportKind; title: string; detail: string }[] = [
  {
    kind: 'csv',
    title: 'Export to CSV',
    detail:
      'Transaction and budget data are exported. CSV files can be loaded by Excel and other spreadsheet programs.',
  },
  {
    kind: 'qif',
    title: 'Export to QIF',
    detail:
      'Transactions are exported, but budget data is not. QIF files can be imported by many other financial programs.',
  },
  {
    kind: 'budget-csv',
    title: 'Export Budget to CSV',
    detail: 'Only budget data is exported. CSV files can be loaded by Excel and other spreadsheet programs.',
  },
];

/**
 * `budgetOnly` offers the budget-only choice, as desktop does on its Budget screen. `view` is the register being
 * searched, if any, for "Export current register view only".
 */
export function ExportSheet({
  exporter,
  budgetOnly,
  view,
  onClose,
}: {
  exporter: Pick<OpenBudget, 'export' | 'saveExports'>;
  budgetOnly?: boolean;
  view?: ExportView;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [viewOnly, setViewOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The files made last, and where they went: the Dropbox folder, or why they could not go there. */
  const [made, setMade] = useState<{ files: ExportFile[]; folder?: string; problem?: string } | null>(null);
  const [shared, setShared] = useState(false);

  const run = async (kind: ExportKind) => {
    const files = exporter.export(kind, viewOnly ? view : undefined);
    if (files.length === 0) return;
    setSaving(true);
    setShared(false);
    try {
      setMade({ files, folder: await exporter.saveExports(files) });
    } catch (e) {
      const words = failureWords(e) || 'The files could not be saved to Dropbox.';
      setMade({
        files,
        problem: words === 'Saving to Dropbox needs a connection.' ? `${words} Share the files instead.` : words,
      });
    } finally {
      setSaving(false);
    }
  };
  // Its own tap: the share sheet needs the tap that asks for it.
  const share = async () => {
    if (made && (await shareFiles(made.files)) !== 'cancelled') setShared(true);
  };
  const names = made?.files.map((f) => f.name).join(', ');

  return (
    <ios-sheet ref={sheet} label="Export">
      <ios-nav-stack>
        <CloseButton />
        <ios-page heading="Export">
          <div className="ios-page-body">
            <Section title="Choose how you would like to export your data">
              {CHOICES.filter((c) => budgetOnly || c.kind !== 'budget-csv').map((c) => (
                <button
                  type="button"
                  key={c.kind}
                  className="ios-row tinted"
                  disabled={saving}
                  onClick={() => run(c.kind)}
                >
                  <span className="ios-row-text grow">
                    <span className="ios-row-title">{c.title}</span>
                    <span className="ios-row-subtitle">{c.detail}</span>
                  </span>
                </button>
              ))}
            </Section>
            {view && (
              <Section>
                <label className="ios-row">
                  <span className="ios-row-label grow">Export current register view only</span>
                  <input
                    type="checkbox"
                    {...{ switch: '' }}
                    role="switch"
                    aria-checked={viewOnly}
                    checked={viewOnly}
                    onChange={(e) => setViewOnly(e.currentTarget.checked)}
                  />
                </label>
              </Section>
            )}
            {saving && (
              <p className="ios-section-footer" role="status">
                Saving to Dropbox…
              </p>
            )}
            {made && !saving && (
              <>
                <p className="ios-section-footer" role="status">
                  {made.folder
                    ? `Saved to ${made.folder} in Dropbox: ${names}`
                    : made.problem
                      ? made.problem.concat(' ', names ?? '')
                      : names}
                </p>
                <Section>
                  <button type="button" className="ios-row tinted" onClick={share}>
                    <span className="ios-row-label grow">Share…</span>
                  </button>
                </Section>
                {shared && (
                  <p className="ios-section-footer" role="status">
                    Shared.
                  </p>
                )}
              </>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
