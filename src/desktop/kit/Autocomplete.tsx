// An autocomplete, as Actual's desktop lays one out: a text field with the matches below it, grouped,
// the first one highlighted. Up and Down move, Enter or Tab picks the highlighted one, Escape gives up.
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface Option<T> {
  key: string;
  label: string;
  /** Options with the same group are listed under its name. */
  group?: string;
  value: T;
  /** Drawn in place of the label. */
  render?: ReactNode;
}

export type Move = 'next' | 'prev' | 'down' | 'up' | null;

export function Autocomplete<T>({
  initial,
  options,
  onPick,
  onCancel,
  onEmpty,
  ariaLabel,
  className,
  prefer,
}: {
  initial: string;
  options: (query: string) => Option<T>[];
  onPick: (value: T, move: Move) => void;
  onCancel: () => void;
  /** Enter or Tab with nothing typed: clears the field (the payee or category becomes none). */
  onEmpty?: (move: Move) => void;
  ariaLabel: string;
  className?: string;
  /** Once something is typed, the first option this takes is highlighted (Actual highlights a match over "Create"). */
  prefer?: (option: Option<T>) => boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initial);
  const [typed, setTyped] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  // Until something is typed, every option shows, with the current one highlighted.
  const list = options(typed ? query : '');
  const current = typed ? -1 : list.findIndex((o) => o.label === initial);
  const preferred = typed && prefer ? Math.max(list.findIndex(prefer), 0) : Math.max(current, 0);
  const highlighted = Math.min(at ?? preferred, list.length - 1);

  useLayoutEffect(() => {
    setBox(input.current?.getBoundingClientRect() ?? null);
    input.current?.select();
  }, []);
  useEffect(() => {
    document.querySelector(`[data-option-index="${highlighted}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);

  const pick = (move: Move) => {
    if (!query.trim() && onEmpty) return onEmpty(move);
    const o = list[highlighted];
    if (o) onPick(o.value, move);
    else onCancel();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') setAt(Math.min(highlighted + 1, list.length - 1));
    else if (e.key === 'ArrowUp') setAt(Math.max(highlighted - 1, 0));
    else if (e.key === 'Enter') pick(e.shiftKey ? 'up' : 'down');
    else if (e.key === 'Tab') pick(e.shiftKey ? 'prev' : 'next');
    else if (e.key === 'Escape') onCancel();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  let lastGroup: string | undefined;
  return (
    <>
      <input
        ref={input}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        value={query}
        className={className}
        onChange={(e) => {
          setQuery(e.target.value);
          setTyped(true);
          setAt(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={onCancel}
      />
      {box &&
        list.length > 0 &&
        createPortal(
          <div
            role="listbox"
            // Keeps the field focused while an option is clicked.
            onMouseDown={(e) => e.preventDefault()}
            className="k-popover k-menu k-autocomplete"
            style={{ top: box.bottom + 2, left: box.left, minWidth: Math.max(box.width, 200) }}
          >
            {list.map((o, i) => {
              const header = o.group !== undefined && o.group !== lastGroup;
              lastGroup = o.group;
              return (
                <div key={o.key}>
                  {header && <div className="k-menu-heading">{o.group}</div>}
                  <div
                    role="option"
                    aria-selected={i === highlighted}
                    data-option-index={i}
                    tabIndex={-1}
                    onMouseEnter={() => setAt(i)}
                    onClick={() => onPick(o.value, null)}
                    onKeyDown={() => {}}
                    data-focused={i === highlighted || undefined}
                    className="k-menu-item k-autocomplete-option"
                  >
                    {o.render ?? o.label}
                  </div>
                </div>
              );
            })}
          </div>,
          // Inside a modal, the list goes in it, so picking from it is not a click outside the modal.
          input.current?.closest<HTMLElement>('[role="dialog"]') ?? document.body,
        )}
    </>
  );
}
