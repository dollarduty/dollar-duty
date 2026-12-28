// The rows the entry sheet is made of.
import type { ReactNode } from 'react';
import { Icon } from '../../kit';

export const accountLabel = (a: { name: string; onBudget: boolean }) => a.name + (a.onBudget ? '' : ' (tracking)');

export function KindIcon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Suggested({ title, children }: { title: string; children: ReactNode }) {
  return (
    <span className="dd-guessed">
      <span>{children}</span>
      <span className="dd-suggested" title={title}>
        Suggested
      </span>
    </span>
  );
}

export function NavRow({
  icon,
  label,
  value,
  onClick,
}: {
  /** None for a row that goes on from the one above. */
  icon?: string;
  label: string;
  value?: ReactNode;
  onClick?: () => void;
}) {
  // Without onClick the row only shows its value, e.g. the account of a transaction being edited.
  return (
    <button type="button" className="ios-row" onClick={onClick} disabled={!onClick}>
      <span className="ios-row-icon">{icon && <Icon name={icon} />}</span>
      <span className="ios-row-label">{label}</span>
      <span className="ios-row-value">{value}</span>
      {onClick && <Chevron />}
    </button>
  );
}

function Chevron() {
  return (
    <svg className="rtl-mirror ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        d="M9 4.5l7.5 7.5L9 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
