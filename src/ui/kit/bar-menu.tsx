// The app bar's trailing end, the same on every tab that has one: the sync status, then a "…" button whose menu hangs
// from the top right corner. Each tab fills the menu with its own items; Settings is the last of them everywhere.
import { type ReactNode, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopoverFocus } from './popover-focus';
import { usePresence } from './presence';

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

/** A menu row's icon: one stroked path, drawn like the bar's SF Symbols. */
export const menuIcon = (d: string) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The menu item that opens Settings, the last item of every tab's menu. */
export const settingsItem = (onSettings: () => void): MenuItem => ({
  label: 'Settings',
  icon: menuIcon('M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0M14 4v4M8 10v4M18 16v4'),
  onSelect: onSettings,
});

/** The menu item that opens the install guide, above Hide Amounts and Settings on every tab: the guide differs by phone. */
export const installAppItem = (platform: 'ios' | 'android', onInstall: () => void): MenuItem => ({
  label: 'Install App',
  detail: platform === 'ios' ? 'Add to your Home Screen' : 'Install on this phone',
  icon: menuIcon('M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 7v7m-3-3 3 3 3-3'),
  onSelect: onInstall,
});

/** The menu item that hides every figure in the app, above Settings on every tab: the screen being looked at may be any. */
export const hideAmountsItem = ([hidden, hide]: readonly [boolean, (on: boolean) => void]): MenuItem => ({
  label: 'Hide Amounts',
  detail: 'For when someone is looking',
  icon: menuIcon(
    'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  ),
  checked: hidden,
  onSelect: () => hide(!hidden),
});

/**
 * The bar's trailing button: "…" with `groups` as its menu. The menu is drawn
 * on the body, so a bar that blurs what is under it (ios-nav-stack's) does not become the menu's containing block.
 */
export function BarActions({ groups }: { groups: MenuItem[][] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <MoreButton open={open} onClick={() => setOpen(!open)} />
      {createPortal(<BarMenu open={open} groups={groups} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function MoreButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ios-bar-button"
      aria-label="More"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <circle cx="5.5" cy="12" r="1.7" fill="currentColor" />
        <circle cx="12" cy="12" r="1.7" fill="currentColor" />
        <circle cx="18.5" cy="12" r="1.7" fill="currentColor" />
      </svg>
    </button>
  );
}

export interface MenuItem {
  label: string;
  /** A second, smaller line. */
  detail?: string;
  icon: ReactNode;
  /** Drawn with a check when set (a switch that is on). */
  checked?: boolean;
  /** A menu row that says why it cannot run yet. */
  disabled?: boolean;
  /** Drawn red, as iOS draws an action that removes something. */
  destructive?: boolean;
  onSelect: () => void;
}

/**
 * A menu hanging from the top right corner, closed by a tap outside it or Escape. Groups sit between separators. Its
 * rows are plain buttons in a dialog, not an ARIA menu (UI-13): Tab goes round them, as it does in the popovers, and a
 * switch row is a toggle button.
 */
export function BarMenu({ open, groups, onClose }: { open: boolean; groups: MenuItem[][]; onClose: () => void }) {
  const { shown, closing } = usePresence(open);
  return shown ? <MenuPanel closing={closing} groups={groups} onClose={onClose} /> : null;
}

function MenuPanel({ closing, groups, onClose }: { closing: boolean; groups: MenuItem[][]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  usePopoverFocus(box, true, onClose);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap outside closes the menu; Escape and its items are the keyboard path */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a tap outside closes the menu; Escape and its items are the keyboard path */}
      <div className="bar-menu-backdrop" onClick={onClose} />
      <div
        className={`bar-menu ${closing ? 'closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="More"
        tabIndex={-1}
        ref={box}
      >
        {groups.map((items, g) => (
          // biome-ignore lint/a11y/useSemanticElements: a group of the menu's rows, not a form fieldset
          <div key={g} className="bar-menu-group" role="group">
            {items.map((item) => (
              <button
                type="button"
                key={item.label}
                className={`bar-menu-item ${item.destructive ? 'destructive' : ''}`}
                disabled={item.disabled}
                aria-pressed={item.checked}
                onClick={() => {
                  // A row tapped again while the menu fades out does nothing: its action runs once.
                  if (closing) return;
                  onClose();
                  item.onSelect();
                }}
              >
                <span className="bar-menu-icon">{item.icon}</span>
                <span className="bar-menu-text">
                  {item.label}
                  {item.detail && <span className="bar-menu-detail">{item.detail}</span>}
                </span>
                {item.checked && <Check />}
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
