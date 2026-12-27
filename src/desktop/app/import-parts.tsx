// Small parts Import's steps share: a step's card, what went wrong, a line of the review with its details inside, and the
// progress bar.
import type { ReactNode } from 'react';
import { IMPORT_STAGE_LABEL, type ImportProgress, importProgressFraction } from '../../engine/import';
import { importProgressCounts } from '../../engine/words/import-progress';
import { NYNAB_IMPORT_WORDS as W } from '../../engine/words/nynab-import';
import { failureWords } from '../../engine/words/problem';
import { Button, Icon } from '../kit';
import { ReportLink } from './ReportProblem';

export const words = (e: unknown, fallback: string) => failureWords(e) || fallback;

/** A step's heading, what it holds, and its buttons. */
export function Sheet({
  heading,
  children,
  footer,
  onSubmit,
}: {
  heading: string;
  children: ReactNode;
  footer: ReactNode;
  onSubmit?: () => void;
}) {
  return (
    <form
      className="dd-launch-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <h2>{heading}</h2>
      <div className="dd-import-body">{children}</div>
      <footer>{footer}</footer>
    </form>
  );
}

export const Back = ({ onPress }: { onPress: () => void }) => (
  <Button className="dd-launch-back" onPress={onPress}>
    Back
  </Button>
);

/** What went wrong, and a way to report it. */
export const Failure = ({ children }: { children: ReactNode }) => (
  <>
    <p className="dd-import-problem" role="alert">
      {children}
    </p>
    <ReportLink what="import-failed" />
  </>
);

/** One line of the review, its count or value in sight and its details inside. */
export function Row({
  title,
  value,
  open = false,
  children,
}: {
  title: string;
  value: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open}>
      <summary>
        <span>{title}</span>
        <span className="dd-import-value">{value}</span>
        <Icon name="chevron-down" size={12} />
      </summary>
      <div className="dd-import-details">{children}</div>
    </details>
  );
}

/** The staged conversion's words and bar, shared by the preview and import waits. */
export function ImportProgressView({ progress, message }: { progress: ImportProgress | null; message?: string }) {
  const fraction = progress ? importProgressFraction(progress) : 0;
  return (
    <div className="dd-import-progress">
      <span role="status" className="dd-import-progress-text">
        {message ?? (progress ? <ProgressWords progress={progress} /> : W.progress.preparing)}
      </span>
      <div
        className="dd-import-progress-bar"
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
