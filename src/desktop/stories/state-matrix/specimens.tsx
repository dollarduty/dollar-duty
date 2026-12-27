// The controls the state matrix draws: each the same element and classes its component renders (named in `source`),
// on the surface it sits on in the app, so the app's own CSS draws it. Keep a specimen's markup in step with its
// source when that changes; the CSS needs no copy, it is the real sheet.
import type { ReactNode } from 'react';
import { Menu as AriaMenu, MenuItem, Radio, RadioGroup } from 'react-aria-components';
import { Button, Icon } from '../../kit';
import type { ForcedState } from './force-states';

export type Surface = 'titlebar' | 'menu' | 'sidebar' | 'page';
/** Controls that should look alike in every state: the drift is counted within a family, never across. */
export type Family = 'quiet' | 'row' | 'bordered' | 'toggle';
export type Column = 'rest' | ForcedState | 'disabled';

export const COLUMNS: { id: Column; name: string; note: string }[] = [
  { id: 'rest', name: 'Rest', note: 'Live: point at it, press it, tab to it' },
  { id: 'hover', name: 'Hover', note: ':hover, [data-hovered]' },
  { id: 'pressed', name: 'Pressed', note: ':active, [data-pressed]' },
  { id: 'focus', name: 'Keyboard focus', note: ':focus-visible, [data-focus-visible], [data-focused]' },
  { id: 'open', name: 'Open', note: 'its menu is showing: [data-open], [aria-expanded]' },
  { id: 'current', name: 'Current', note: 'chosen: [aria-current], [aria-pressed], [data-selected]' },
  { id: 'disabled', name: 'Disabled', note: 'drawn disabled for real' },
];

export const SURFACES: { id: Surface; name: string }[] = [
  { id: 'titlebar', name: 'Title bar' },
  { id: 'menu', name: 'Inside a menu' },
  { id: 'sidebar', name: 'Sidebar' },
  { id: 'page', name: 'Page' },
];

export const FAMILIES: { id: Family; name: string }[] = [
  { id: 'quiet', name: 'Quiet' },
  { id: 'row', name: 'Rows' },
  { id: 'bordered', name: 'Bordered' },
  { id: 'toggle', name: 'Toggles' },
];

export interface Specimen {
  id: string;
  name: string;
  /** The component and class that draw it in the app. */
  source: string;
  surface: Surface;
  family: Family;
  /** Drawn in its own colours (a tone, the accent): its text is left out of the family's text under the pointer. */
  tinted?: boolean;
  /** The states this control has in the app: a state it has but draws no differently is drift. */
  has: Column[];
  /** The element that takes the state, inside the cell; the first button, link or menu row when not given. */
  target?: string;
  render: (p: { disabled: boolean }) => ReactNode;
}

const ALL_BUTTON: Column[] = ['rest', 'hover', 'pressed', 'focus', 'disabled'];

export const SPECIMENS: Specimen[] = [
  {
    id: 'back',
    name: 'Back',
    source: 'PageNav.tsx · k-btn-bare dd-page-nav',
    surface: 'titlebar',
    family: 'quiet',
    has: ALL_BUTTON,
    render: ({ disabled }) => (
      <Button variant="bare" isDisabled={disabled} aria-label="Back" className="dd-quiet dd-page-nav">
        <Icon name="chevron-left" size={14} className="dd-mirror" />
      </Button>
    ),
  },
  {
    id: 'account-chip',
    name: 'Account chip',
    source: 'AccountMenu.tsx · dd-account',
    surface: 'sidebar',
    family: 'quiet',
    has: ['rest', 'hover', 'pressed', 'focus', 'open'],
    render: () => (
      <button
        type="button"
        aria-label="you@example.com, Offline · 2 waiting, account menu"
        aria-haspopup="menu"
        aria-expanded={false}
        className="dd-account k-layer"
      >
        <span className="dd-account-avatar" data-initial="Y" data-tone="warning" aria-hidden="true" />
        <span className="dd-account-text">
          <span className="dd-account-who">you@example.com</span>{' '}
          <span className="dd-account-sync">Offline · 2 waiting</span>
        </span>
        <Icon name="chevron-down" size={12} className="dd-account-caret" />
      </button>
    ),
  },
  {
    id: 'budget-name',
    name: 'Budget name',
    source: 'BudgetMenu.tsx · k-btn-bare dd-budget-name',
    surface: 'titlebar',
    family: 'quiet',
    has: ['rest', 'hover', 'pressed', 'focus', 'open'],
    render: () => (
      <Button
        variant="bare"
        aria-label="My Budget menu"
        aria-haspopup="menu"
        aria-expanded={false}
        className="dd-budget-name"
      >
        <span style={{ whiteSpace: 'nowrap' }}>My Budget</span>
        <Icon name="caret" size={7} style={{ marginInlineStart: 5, flexShrink: 0 }} />
      </Button>
    ),
  },
  {
    id: 'menu-row',
    name: 'Menu row',
    source: 'kit/Menu.tsx · k-menu-item',
    surface: 'menu',
    family: 'row',
    has: ['rest', 'hover', 'pressed', 'focus', 'current', 'disabled'],
    target: '[role^="menuitem"]',
    render: ({ disabled }) => (
      <AriaMenu aria-label="Menu" className="k-menu" disabledKeys={disabled ? ['row'] : []}>
        <MenuItem id="row" textValue="New account" className="k-menu-item">
          <span className="k-menu-text">New account</span>
          <kbd className="k-menu-key">⌘N</kbd>
        </MenuItem>
      </AriaMenu>
    ),
  },
  {
    id: 'nav-row',
    name: 'Page row (Budget)',
    source: 'Sidebar.tsx · .dd-side a',
    surface: 'sidebar',
    family: 'row',
    has: ['rest', 'hover', 'pressed', 'focus', 'current'],
    render: () => (
      <div className="dd-nav">
        <a href="#budget" className="k-layer">
          <Icon name="budget" size={15} style={{ color: 'var(--d-side-text-2)' }} />
          <span className="dd-nav-text">Budget</span>
        </a>
      </div>
    ),
  },
  {
    id: 'add-account',
    name: 'Add account',
    source: 'Sidebar.tsx · button.dd-side-add',
    surface: 'sidebar',
    family: 'row',
    has: ['rest', 'hover', 'pressed', 'focus'],
    render: () => (
      <button type="button" className="dd-side-add k-layer">
        <Icon name="add" size={11} /> Add account
      </button>
    ),
  },
  {
    id: 'normal',
    name: 'Button',
    source: 'kit/Button.tsx · k-btn-normal',
    surface: 'page',
    family: 'bordered',
    has: ALL_BUTTON,
    render: ({ disabled }) => <Button isDisabled={disabled}>Add transaction</Button>,
  },
  {
    id: 'primary',
    name: 'Primary button',
    source: 'kit/Button.tsx · k-btn-primary',
    surface: 'page',
    family: 'bordered',
    tinted: true,
    has: ALL_BUTTON,
    render: ({ disabled }) => (
      <Button variant="primary" isDisabled={disabled}>
        Save
      </Button>
    ),
  },
  {
    id: 'bare',
    name: 'Bare button',
    source: 'kit/Button.tsx · k-btn-bare',
    surface: 'page',
    family: 'quiet',
    has: ALL_BUTTON,
    render: ({ disabled }) => (
      <Button variant="bare" isDisabled={disabled}>
        Undo
      </Button>
    ),
  },
  {
    id: 'chip',
    name: 'Chip',
    source: 'kit/Chips.tsx · k-chip',
    surface: 'page',
    family: 'toggle',
    has: ['rest', 'hover', 'pressed', 'focus', 'current', 'disabled'],
    target: '.k-chip',
    render: ({ disabled }) => (
      <RadioGroup aria-label="Show" orientation="horizontal" className="k-chips-group" isDisabled={disabled}>
        <Radio value="all" className="k-chip">
          <span className="k-chip-text">All</span>
        </Radio>
      </RadioGroup>
    ),
  },
  {
    id: 'tab',
    name: 'Tab',
    source: 'ReportsPage.tsx · dd-tab',
    surface: 'page',
    family: 'toggle',
    // A tab is words over a line: like a Mac's, it shows no press.
    has: ['rest', 'hover', 'focus', 'current'],
    render: () => (
      <div className="dd-tabs">
        <button type="button" className="dd-tab" aria-pressed={false}>
          Spending
        </button>
      </div>
    ),
  },
];
