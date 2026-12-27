// Small parts Import's pages share: what went wrong, a line of the review with its details inside, and the progress bar.
import type { ReactNode } from 'react';
import { IMPORT_STAGE_LABEL, type ImportProgress, importProgressFraction } from '../../../engine/import';
import { importProgressCounts } from '../../../engine/words/import-progress';
import { NYNAB_IMPORT_WORDS as W } from '../../../engine/words/nynab-import';
import { failureWords } from '../../../engine/words/problem';
import { ReportOffer } from '../../context';
import { Chevron } from './chevron';

export const words = (e: unknown, fallback: string) => failureWords(e) || fallback;

/** What went wrong, and a way to report it. */
export const Failure = ({ children }: { children: ReactNode }) => (
  <section className="ios-section">
    <p className="ios-section-footer" role="alert">
      {children}
    </p>
    <ReportOffer what="import-failed" />
  </section>
);

/** One line of the review, its count in sight and its details inside. */
export function Disclosure({
  title,
  value,
  open = false,
  children,
}: {
  title: string;
  value: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="import-details" open={open}>
      <summary className="ios-row">
        <span className="ios-row-label">{title}</span>
        <span className="ios-row-value">{value}</span>
        <Chevron />
      </summary>
      {children}
    </details>
  );
}

/** The staged conversion's words and bar, shared by the preview and import waits. */
export function ImportProgressView({ progress, message }: { progress: ImportProgress | null; message?: string }) {
  const fraction = progress ? importProgressFraction(progress) : 0;
  return (
    <div className="import-progress">
      <span className="import-progress-text" role="status">
        {message ?? (progress ? <ProgressWords progress={progress} /> : W.progress.preparing)}
      </span>
      <div
        className="import-progress-bar"
        role="progressbar"
        aria-label="Import progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
      >
        <span style={{ transform: `scaleX(${fraction})` }} />
      </div>
    </div>
  );
}

function ProgressWords({ progress }: { progress: ImportProgress }) {
  const label = IMPORT_STAGE_LABEL[progress.stage];
  const counts = importProgressCounts(progress);
  if (!counts) return <>{label}…</>;
  return (
    <>
      {label} <bdi>{counts.current}</bdi> of <bdi>{counts.total}</bdi>…
    </>
  );
}
