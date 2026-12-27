// The sheet that chooses Activity's categories: every category under its group's header, Transfers first, each a row
// that a tap checks or unchecks. What is chosen applies as it is tapped; Done closes the sheet.
import { useRef } from 'react';
import type { Category } from '../../../engine/budget/model';
import { Check, type IosSheet, Section, useElementEvent } from '../../kit';
import { TRANSFERS } from './category-filter';

/** "Categories", or how many are chosen: what the button that opens the sheet says. */
export const filterLabel = (chosen: ReadonlySet<string>) =>
  chosen.size ? `${chosen.size} ${chosen.size === 1 ? 'category' : 'categories'}` : 'All Categories';

export function CategoryFilterSheet({
  categories,
  chosen,
  onChoose,
  onClose,
}: {
  /** Income first, then each group's in desktop's order, then the hidden ones: as the view lists them. */
  categories: Category[];
  chosen: ReadonlySet<string>;
  onChoose: (chosen: Set<string>) => void;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    onChoose(next);
  };
  const groups = new Map<string, Category[]>();
  for (const c of categories) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  const row = (id: string, label: string) => (
    // biome-ignore lint/a11y/useSemanticElements: an iOS checkmark row, not a checkbox input
    <button
      type="button"
      key={id}
      className="ios-row"
      role="checkbox"
      aria-checked={chosen.has(id)}
      onClick={() => toggle(id)}
    >
      <span className="ios-row-label grow">{label}</span>
      {chosen.has(id) && <Check />}
    </button>
  );
  return (
    <ios-sheet ref={sheet} label="Categories">
      <ios-nav-stack>
        <button
          type="button"
          slot="trailing"
          className="ios-bar-button prominent"
          aria-label="Done"
          onClick={() => sheet.current?.close()}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <ios-page heading="Categories">
          <div className="ios-page-body">
            {chosen.size > 0 && (
              <Section>
                <button type="button" className="ios-row tinted" onClick={() => onChoose(new Set())}>
                  <span className="ios-row-label grow">Show All Categories</span>
                </button>
              </Section>
            )}
            <Section>{row(TRANSFERS, 'Transfers')}</Section>
            {[...groups].map(([group, list]) => (
              <Section key={group} title={group}>
                {list.map((c) => row(c.id, c.name))}
              </Section>
            ))}
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
