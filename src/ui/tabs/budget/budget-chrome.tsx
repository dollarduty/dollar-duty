// The Budget bar's extra controls: the filter button with its sheet of views. The "…" menu is the kit's (bar-menu.tsx).
import { SlideUp, useBack } from '../../kit';
import { type CustomViews, customViewId, VIEW_WORDS, type ViewChoice } from '../../../engine/budget/plan';
import { FILTERS, type FilterId, TARGET_FILTERS } from './budget-view';

const Check = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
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

/** Three lines, shorter towards the bottom: SF Symbols' line.3.horizontal.decrease. */
export function FilterButton({
  active,
  disabled,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`ios-bar-button ${active ? 'filtering' : ''}`}
      aria-label={active ? 'Views, filtered' : 'Views'}
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M4 7h16M7 12h10M10 17h4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/**
 * Which categories to show, from the bottom, like the YNAB app's Views: the built-in filters and the budget's custom views,
 * in the order Manage Views keeps on desktop. Views are made and edited on desktop; the phone picks them.
 */
export function FilterSheet({
  open,
  filter,
  targets = false,
  custom,
  onPick,
  onClose,
}: {
  open: boolean;
  filter: ViewChoice;
  /** The budget has targets: Underfunded, Overfunded and Snoozed are offered too. */
  targets?: boolean;
  /** The budget's custom views and the chips' order; absent, the filters in their own order. */
  custom?: CustomViews;
  onPick: (filter: ViewChoice) => void;
  onClose: () => void;
}) {
  useBack(open, onClose);
  const order: ViewChoice[] = custom?.order ?? FILTERS.map((f) => f.id);
  const rows = order.flatMap((id): { id: ViewChoice; label: string }[] => {
    const viewId = customViewId(id);
    if (viewId !== null) {
      const v = custom?.views.find((x) => x.id === viewId);
      return v ? [{ id, label: v.name }] : [];
    }
    const f = FILTERS.find((x) => x.id === id);
    return f && (targets || !TARGET_FILTERS.includes(f.id as FilterId)) ? [{ id, label: f.label }] : [];
  });
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap outside closes it; Close is the keyboard way out */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a tap outside closes it; Close is the keyboard way out */}
      {open && <div className="views-backdrop" onClick={onClose} />}
      <SlideUp open={open} className="views-sheet">
        <div role="dialog" aria-modal="true" aria-label="Views" className="views">
          <div className="views-top">
            <button type="button" className="ios-bar-button" aria-label="Close" onClick={onClose}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </button>
            <div className="views-title">{VIEW_WORDS.views}</div>
            <span className="views-spacer" />
          </div>
          <div className="ios-group">
            {rows.map((f) => (
              // biome-ignore lint/a11y/useSemanticElements: an iOS checkmark row, not a radio input
              <button
                type="button"
                key={f.id}
                className="ios-row views-row"
                role="radio"
                aria-checked={f.id === filter}
                onClick={() => onPick(f.id)}
              >
                <span className="ios-row-label">{f.label}</span>
                {f.id === filter && <Check />}
              </button>
            ))}
          </div>
        </div>
      </SlideUp>
    </>
  );
}
