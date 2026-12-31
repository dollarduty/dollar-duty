// The first page of Settings: the budget, this device, the app's own choices, signing out, and help.
import { useEffect, useState, useSyncExternalStore } from 'react';
import icon from '../../../assets/brand/icon.svg';
import type { BudgetView } from '../../../engine/budget/session';
import { BANK_WORDS } from '../../../engine/bank';
import type { Prefs } from '../../../engine/prefs';
import { withPlace } from '../../../engine/prefs/place';
import { viewHref } from '../../../engine/prefs/site';
import { problemWords } from '../../../engine/words/problem';
import { sinceLabel } from '../../../engine/words/since';
import { budgetEntries } from '../../../views/budget-actions';
import { HELP_WORDS } from '../../../views/help';
import { reopenApp, UPDATE_READY_WORDS, UPDATE_REOPEN_LABEL, useUpdateReady } from '../../../views/update';
import { here, useAccountEmail, useBudget, useDevice, useUiMemory } from '../../context';
import { AccountSection } from '../pickers/budget-picker';
import { Chevron } from '../pickers/chevron';
import { installPlatformNow } from './ios-install';
import { appearanceLabel, bankValue, devicesValue, lettersWarning } from './settings-pages';
import type { SettingsPageName } from './settings-page';

type Push = (page: SettingsPageName) => void;

/** A gentle note when the browser wouldn’t promise to keep this phone’s changes; nothing otherwise. */
function StorageNote() {
  const { storageKept } = useDevice();
  if (storageKept() !== false) return null;
  return (
    <section className="ios-section">
      <p className="ios-section-footer">
        Your browser may clear changes that haven’t synced if you don’t open the app for a week. Sync soon, or add
        Dollar Duty to your Home Screen to keep them safe.
      </p>
    </section>
  );
}

/** Amounts finer than the currency's smallest unit: desktop rounds as it adds them up, so a total may be a unit off. */
const irregularWarning = (n: number) =>
  `${n === 1 ? '1 amount in this budget is' : `${n} amounts in this budget are`} finer than the currency’s smallest unit. YNAB4 rounds as it adds them up, so a total here may differ from YNAB4 by that unit.`;

export function SettingsHome({
  view,
  push,
  onSync,
  signingOut,
  onSignOut,
}: {
  view: BudgetView;
  push: Push;
  onSync: () => void;
  signingOut: boolean;
  onSignOut: () => void;
}) {
  return (
    <div className="ios-page-body">
      <BudgetSection view={view} push={push} onSync={onSync} />
      <DeviceSection view={view} push={push} />
      <AppSection view={view} push={push} />
      <StorageNote />
      <AccountSection email="" busy={signingOut} onSignOut={onSignOut} />
      <HelpSection push={push} />
    </div>
  );
}

/** The open budget, its Dropbox and its sync. */
function BudgetSection({ view, push, onSync }: { view: BudgetView; push: Push; onSync: () => void }) {
  const { status: sync, path: budgetPath } = view;
  const email = useAccountEmail();
  const { bank } = useDevice();
  return (
    <section className="ios-section">
      <div className="ios-group">
        <button type="button" className="ios-row" onClick={() => push('budgets')}>
          <span className="ios-row-label">Budget</span>
          <span className="ios-row-value">{view.name}</span>
          <Chevron />
        </button>
        {budgetEntries({ import: () => push('import-budget'), new: () => push('new-budget') }).map((e) => (
          <button key={e.kind} type="button" className="ios-row" onClick={e.onSelect}>
            <span className="ios-row-label grow">{e.label}</span>
            <Chevron />
          </button>
        ))}
        <div className="ios-row">
          <span className="ios-row-label">Dropbox</span>
          <span className="ios-row-value">{email || '…'}</span>
        </div>
        <div className="ios-row">
          <span className="ios-row-label">Last Sync</span>
          <span className="ios-row-value">
            {sync.kind === 'syncing'
              ? 'Syncing…'
              : sync.kind === 'waiting'
                ? 'Waiting for another tab'
                : sinceLabel(sync.lastSync)}
          </span>
        </div>
        <div className="ios-row">
          <span className="ios-row-label">Waiting to Upload</span>
          <span className="ios-row-value">{view.waiting}</span>
        </div>
        <button
          type="button"
          className="ios-row tinted"
          disabled={sync.kind === 'syncing' || sync.kind === 'waiting'}
          onClick={onSync}
        >
          <span className="ios-row-label grow">{sync.kind === 'syncing' ? 'Syncing…' : 'Sync Now'}</span>
        </button>
        <button type="button" className="ios-row" onClick={() => push('plan')}>
          <span className="ios-row-label grow">Plan Settings</span>
          <Chevron />
        </button>
        <button type="button" className="ios-row" onClick={() => push('bank')}>
          <span className="ios-row-label">{BANK_WORDS.setting}</span>
          <span className="ios-row-value">{bankValue(bank.state(), budgetPath)}</span>
          <Chevron />
        </button>
      </div>
      {sync.kind === 'error' && (
        <p className="ios-section-footer" role="alert">
          {problemWords(sync.problem)}
        </p>
      )}
      {view.irregular.length > 0 && (
        <p className="ios-section-footer warning" role="alert">
          {irregularWarning(view.irregular.length)}
        </p>
      )}
    </section>
  );
}

/** This device, as the budget knows it. */
function DeviceSection({ view, push }: { view: BudgetView; push: Push }) {
  const { devices: letters } = view;
  const budgets = useBudget();
  return (
    <section className="ios-section">
      <div className="ios-group">
        <div className="ios-row">
          <span className="ios-row-label">Name</span>
          <span className="ios-row-value">{budgets.deviceName()}</span>
        </div>
        <div className="ios-row">
          <span className="ios-row-label">Device ID</span>
          <span className="ios-row-value">{view.device || 'Assigned at first sync'}</span>
        </div>
        <button type="button" className="ios-row" onClick={() => push('devices')}>
          <span className="ios-row-label">Devices in Budget</span>
          <span className="ios-row-value">{devicesValue(letters)}</span>
          <Chevron />
        </button>
      </div>
      {lettersWarning(letters) ? (
        <p className="ios-section-footer warning" role="alert">
          {lettersWarning(letters)}
        </p>
      ) : (
        <p className="ios-section-footer">
          Other Dollar Duty devices on this budget show this name. YNAB4 doesn’t show device names.
        </p>
      )}
    </section>
  );
}

/** What this device keeps for itself. */
function AppSection({ view, push }: { view: BudgetView; push: Push }) {
  const { accounts } = view;
  const { settings, view: deviceView, site } = useDevice();
  // The desktop view, kept as this device's choice. It is on this site, so it opens
  // signed in, on the same budget, at the same place (engine/prefs/place.ts). The demo opens the desktop's demo.
  const memory = useUiMemory();
  const openDesktop = () => {
    deviceView.choose('desktop');
    location.assign(withPlace(viewHref(site, 'desktop', location.pathname, location.search), here(memory)));
  };
  // The look the phone keeps: the row shows it, and redraws when it changes.
  const appearance = useSyncExternalStore(settings.appearance.subscribe, settings.appearance.get);
  // These preferences live in localStorage; a copy is kept so the rows redraw as they change.
  const [prefs, setPrefs] = useState<Prefs>(settings.prefs.get);
  useEffect(() => settings.shared.onAdopted(() => setPrefs(settings.prefs.get())), [settings]);
  const change = (patch: Partial<Prefs>) => {
    settings.prefs.set(patch);
    setPrefs(settings.prefs.get());
  };
  const install = installPlatformNow();
  return (
    <section className="ios-section">
      <h3 className="ios-section-header">App</h3>
      <div className="ios-group">
        <button type="button" className="ios-row" onClick={() => push('account')}>
          <span className="ios-row-label">Default Account</span>
          <span className="ios-row-value">
            {accounts.find((a) => a.id === (view.defaultAccount ?? null))?.name ?? 'Last Used'}
          </span>
          <Chevron />
        </button>
        <label className="ios-row">
          <span className="ios-row-label grow">Haptics</span>
          <input
            type="checkbox"
            {...{ switch: '' }}
            role="switch"
            aria-checked={prefs.haptics}
            checked={prefs.haptics}
            onChange={(e) => change({ haptics: e.currentTarget.checked })}
          />
        </label>
        <label className="ios-row">
          <span className="ios-row-label grow">Calculator Keys</span>
          <input
            type="checkbox"
            {...{ switch: '' }}
            role="switch"
            aria-checked={prefs.mathKeys}
            checked={prefs.mathKeys}
            onChange={(e) => change({ mathKeys: e.currentTarget.checked })}
          />
        </label>
        <label className="ios-row">
          <span className="ios-row-label grow">Open to New Transaction</span>
          <input
            type="checkbox"
            {...{ switch: '' }}
            role="switch"
            aria-checked={prefs.openToEntry}
            checked={prefs.openToEntry}
            onChange={(e) => change({ openToEntry: e.currentTarget.checked })}
          />
        </label>
        <button type="button" className="ios-row" onClick={() => push('appearance')}>
          <span className="ios-row-label">Appearance</span>
          <span className="ios-row-value">{appearanceLabel(appearance)}</span>
          <Chevron />
        </button>
        <button type="button" className="ios-row" onClick={openDesktop}>
          <span className="ios-row-label grow">Desktop view</span>
          <Chevron />
        </button>
        {install && (
          <button type="button" className="ios-row" onClick={() => push('install')}>
            <span className="ios-row-label grow">Install App</span>
            <Chevron />
          </button>
        )}
      </div>
    </section>
  );
}

/** Help, and the version. */
function HelpSection({ push }: { push: Push }) {
  const updateReady = useUpdateReady();
  return (
    <section className="ios-section">
      <div className="ios-group">
        <button type="button" className="ios-row" onClick={() => push('help')}>
          <span className="ios-row-label grow">{HELP_WORDS.help}</span>
          <Chevron />
        </button>
        <div className="ios-row">
          <img className="ios-row-icon app-mark brand-icon" src={icon} alt="" width="29" height="29" />
          <span className="ios-row-label">Dollar Duty</span>
          <span className="ios-row-value">{`${__APP_VERSION__} (${__APP_COMMIT__})`}</span>
        </div>
      </div>
      {updateReady && (
        <p className="ios-section-footer">
          {UPDATE_READY_WORDS}.{' '}
          <button type="button" className="link" onClick={reopenApp}>
            {UPDATE_REOPEN_LABEL}
          </button>
        </p>
      )}
    </section>
  );
}
