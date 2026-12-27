// Pieces of the inset grouped forms inside the sheets' pages: sections, the search field, the check mark, the sheet's ✕ and
// confirming buttons.
import { type ReactNode, useEffect, useRef } from 'react';
import { handOffKeyboard, releaseKeyboard } from './keyboard';
import type { IosSheet } from './sheet';

export function Check() {
  return (
    <svg className="ios-check" viewBox="0 0 24 24" width="18" height="18" aria-label="Selected">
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
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="ios-section">
      {title && <h3 className="ios-section-header">{title}</h3>}
      <div className="ios-group">{children}</div>
    </section>
  );
}

export function SearchField({
  value,
  placeholder,
  onInput,
  onEnter,
  focusOnMount = false,
}: {
  value: string;
  placeholder: string;
  onInput: (v: string) => void;
  onEnter?: () => void;
  /** Puts the cursor and keyboard in the field as its page opens, for a picker that is typed into first. */
  focusOnMount?: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  // Focus waits until the <ios-page> that holds the field has finished sliding in, so the keyboard and any viewport
  // resize don't land mid-animation. The tap that pushed the page already put a primer in focus (keyboard.ts), and the
  // field takes focus from it here, so the keyboard stays up. A page with no animation running (reduced motion, or not
  // pushed) takes focus at once. Leaving the page before the slide ends drops the primer.
  useEffect(() => {
    if (!focusOnMount) return;
    const input = field.current;
    if (!input) return;
    const focus = () => handOffKeyboard(input);
    const page = input.closest('ios-page');
    if (!page?.getAnimations?.().length) return focus();
    const done = (e: Event) => {
      if (e.target === page) finish();
    };
    const finish = () => {
      clearTimeout(fallback);
      page.removeEventListener('animationend', done);
      focus();
    };
    // Fallback in case animationend never fires (the animation was cancelled).
    const fallback = setTimeout(finish, 600);
    page.addEventListener('animationend', done);
    return () => {
      clearTimeout(fallback);
      page.removeEventListener('animationend', done);
      releaseKeyboard();
    };
  }, [focusOnMount]);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a form, so the keyboard's Search key submits it
    <form
      className="ios-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onEnter?.();
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <path d="M15.5 15.5L20 20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      {/* Not focused on open unless asked: the keyboard comes up only when you tap here, as in iOS. */}
      <input
        ref={field}
        type="search"
        enterKeyHint="done"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onInput={(e) => onInput(e.currentTarget.value)}
        autoComplete="off"
        autoCorrect="off"
      />
    </form>
  );
}

/**
 * The sheet's ✕, leading in its bar: closes the sheet it is in as a drag down would, so an owner holding unsaved work can
 * still stop the close and ask. Every sheet has one, or a Done (`ConfirmButton`) when there is nothing to cancel.
 */
export function CloseButton() {
  return (
    <button
      type="button"
      slot="leading"
      className="ios-bar-button"
      aria-label="Close"
      onClick={(e) => e.currentTarget.closest<IosSheet>('ios-sheet')?.requestClose()}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/** The sheet's confirming button, tinted, with a check mark: Save, Move. */
export function ConfirmButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      slot="trailing"
      className="ios-bar-button prominent"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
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
  );
}

/** A row that shows a choice and opens the phone's own picker of `children` options. */
export function SelectRow({
  label,
  value,
  shown,
  onChange,
  children,
}: {
  label: string;
  value: string;
  shown: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="ios-row">
      <span className="ios-row-label">{label}</span>
      <span className="ios-row-value">{shown}</span>
      <svg className="ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
        <path
          d="M8 9l4-4 4 4M8 15l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <select
        className="ios-overlay"
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.currentTarget.value)}
      >
        {children}
      </select>
    </label>
  );
}
