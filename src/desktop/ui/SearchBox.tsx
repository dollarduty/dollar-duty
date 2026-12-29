// The register's search with desktop's drop-down (engine/budget/view/suggest.ts, as the phone's search shows it): while
// the field has focus, the filters that fit what is typed ("Payee: …", "Category: …", the date forms); picking one
// puts it in the search in place of the term being typed. Up and Down move, Enter picks. Escape steps back one thing at
// a time (model/category-search.ts escapeStep): the drop-down, then what is typed, then the field where it folds away.
// The field is a combobox while it has a drop-down, so a screen reader hears the row the arrows reach.
import { useId, useState } from 'react';
import { css } from '@emotion/css';
import { type SearchSuggestion, withSuggestion } from '../../engine/budget/view';
import { escapeStep } from '../model/category-search';
import { useOpenBudget, useView } from '../data/context';
import { Icon, Stack } from '../kit';

export function SearchBox({
  register,
  query,
  onQuery,
  label = 'Search transactions',
  placeholder = 'Search',
  suggest,
  width = 250,
  onDismiss,
  corner = false,
  onBackspaceEmpty,
}: {
  register: string;
  query: string;
  onQuery: (q: string) => void;
  /** What the field is for, for a screen reader: the register's transactions, or the budget's categories. */
  label?: string;
  /** What the empty field shows: the budget's says what it searches. */
  placeholder?: string;
  /** Which of the engine's rows the drop-down offers; all of them when none is given; false for no drop-down at all (the
   * budget's, whose table below is filtered as it is typed). */
  suggest?: ((s: SearchSuggestion) => boolean) | false;
  /** The field's width: the register's toolbar gives it 250px, the budget's corner its whole line. */
  width?: number | string;
  /** Escape with no drop-down showing and nothing typed: the budget's corner folds the field away. */
  onDismiss?: () => void;
  /** The budget corner's field: 28px high, its magnifier the size and place of the icon it grows out of. */
  corner?: boolean;
  /** Backspace in the empty field: the register takes its last filter chip off, as a token field does. */
  onBackspaceEmpty?: () => void;
}) {
  const open = useOpenBudget();
  useView();
  const [focused, setFocused] = useState(false);
  const [closed, setClosed] = useState(false);
  const [at, setAt] = useState(0);
  const listId = useId();
  const offers = suggest !== false;
  const all =
    offers && focused && !closed ? open.searchSuggestions(register, query).filter((s) => !suggest || suggest(s)) : [];
  const pickable = all.map((s, i) => (s.text === null ? -1 : i)).filter((i) => i >= 0);
  const highlighted = pickable.includes(at) ? at : (pickable[0] ?? -1);
  const pick = (text: string) => {
    onQuery(withSuggestion(query, text));
    setAt(0);
  };
  return (
    <Stack style={{ position: 'relative', width }}>
      {/* Centred on the field's height, at its start in either direction. */}
      <Icon
        name="search"
        size={corner ? 16 : 14}
        style={{
          position: 'absolute',
          insetInlineStart: corner ? 7 : 8,
          top: '50%',
          transform: 'translateY(-50%)',
          color: corner ? 'var(--d-tool)' : 'var(--d-muted)',
        }}
      />
      <input
        type="search"
        data-dd-find=""
        placeholder={placeholder}
        aria-label={label}
        {...(offers && {
          role: 'combobox',
          'aria-autocomplete': 'list' as const,
          'aria-expanded': all.length > 0,
          'aria-controls': all.length ? listId : undefined,
          'aria-activedescendant': all.length && highlighted >= 0 ? `${listId}-${highlighted}` : undefined,
        })}
        value={query}
        onChange={(e) => {
          onQuery(e.target.value);
          setClosed(false);
          setAt(0);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Backspace' && !query && onBackspaceEmpty) {
            e.preventDefault();
            onBackspaceEmpty();
            return;
          }
          if (e.key === 'Escape') {
            const step = escapeStep(all.length > 0, query, Boolean(onDismiss));
            if (!step) return;
            e.preventDefault();
            if (step === 'close-list') setClosed(true);
            else if (step === 'clear') onQuery('');
            else onDismiss?.();
            return;
          }
          if (!all.length) return;
          const k = pickable.indexOf(highlighted);
          if (e.key === 'ArrowDown') setAt(pickable[Math.min(k + 1, pickable.length - 1)] ?? 0);
          else if (e.key === 'ArrowUp') setAt(pickable[Math.max(k - 1, 0)] ?? 0);
          else if (e.key === 'Enter' && highlighted >= 0) pick(all[highlighted].text as string);
          else return;
          e.preventDefault();
        }}
        className={css(
          corner
            ? {
                font: 'inherit',
                boxSizing: 'border-box',
                width: '100%',
                height: 28,
                paddingBlock: 0,
                // Clear of the icon at its start and the corner's close button at its end.
                paddingInline: 30,
                borderRadius: 8,
                border: '1px solid var(--d-card-line)',
                background: 'var(--d-chip)',
                color: 'var(--d-text)',
                outline: 0,
                ':hover': { borderColor: 'var(--d-chip-line)' },
                ':focus': { borderColor: 'var(--d-focus)', background: 'var(--d-card)' },
              }
            : {
                font: 'inherit',
                width: '100%',
                paddingBlock: 6,
                paddingInline: '28px 8px',
                borderRadius: 8,
                border: `1px solid var(--d-input-line)`,
                background: 'var(--d-card)',
                color: 'var(--d-text)',
                outline: 0,
                ':focus': { borderColor: 'var(--d-focus)', background: 'var(--d-card)' },
              },
        )}
      />
      {all.length > 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label="Search filters"
          // Keeps the field focused while a row is clicked. It hangs from the field's end in the register's toolbar, at the
          // window's end, and from its start in the budget's corner, at the window's start.
          onMouseDown={(e) => e.preventDefault()}
          className={css({
            position: 'absolute',
            top: '100%',
            ...(corner ? { insetInlineStart: 0 } : { insetInlineEnd: 0 }),
            marginTop: 2,
            minWidth: '100%',
            maxWidth: 380,
            maxHeight: 320,
            overflowY: 'auto',
            zIndex: 20,
            padding: '5px 0',
            borderRadius: 10,
            backgroundColor: 'var(--d-card)',
            color: 'var(--d-text)',
            boxShadow: 'var(--d-elevation-2)',
          })}
        >
          {all.map((s, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: the rows are the engine's list for this query, in its order
              key={i}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === highlighted}
              aria-disabled={s.text === null}
              tabIndex={-1}
              onMouseEnter={() => s.text !== null && setAt(i)}
              onClick={() => s.text !== null && pick(s.text)}
              onKeyDown={() => {}}
              className={css({
                padding: '4px 10px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                cursor: 'pointer',
                fontStyle: s.text === null ? 'italic' : undefined,
                color: s.text === null ? 'var(--d-text-2)' : undefined,
                backgroundColor: i === highlighted ? 'var(--d-band)' : undefined,
              })}
            >
              {s.prefix && <span style={{ color: 'var(--d-text-2)' }}>{s.prefix}</span>}
              <span style={{ fontWeight: s.heading ? 'var(--fw-semibold)' : undefined }}>{s.description}</span>
            </div>
          ))}
        </div>
      )}
    </Stack>
  );
}
