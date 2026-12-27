// The pages Settings pushes that only show or set something on this phone.
import type { Appearance } from '../../../engine/prefs';
import { Check } from '../pickers/budget-picker';
import { useState } from 'react';
import type { Account, Currency } from '../../../engine/budget/model';
import type { DeviceKind, LetterUsage, Saved } from '../../../engine/budget/session';
import {
  BANK_WORDS,
  bankLabel,
  BankProblem,
  type BankState,
  connectBank,
  deviceStorage,
  disconnectBank,
  type Formats,
  formatsOf,
  linksOf,
  readBank,
  refreshBank,
  roundingWarning,
  setBankLink,
} from '../../../engine/edit';
import { ActionSheet, SelectRow } from '../../kit';
import { failureWords } from '../../../engine/words/problem';
import { FormatRows } from '../pickers/format-rows';

const APPEARANCE_LABEL: Record<Appearance, string> = { system: 'System', light: 'Light', dark: 'Dark' };

export const appearanceLabel = (a: Appearance) => APPEARANCE_LABEL[a];

export function AppearancePage({ choice, onChoose }: { choice: Appearance; onChoose: (a: Appearance) => void }) {
  return (
    <section className="ios-section">
      <div className="ios-group">
        {(Object.keys(APPEARANCE_LABEL) as Appearance[]).map((a) => (
          <button
            type="button"
            key={a}
            className="ios-row"
            aria-current={a === choice ? 'true' : undefined}
            onClick={() => onChoose(a)}
          >
            <span className="ios-row-label grow">{APPEARANCE_LABEL[a]}</span>
            {a === choice && <Check />}
          </button>
        ))}
      </div>
      <p className="ios-section-footer">System follows your iPhone's Light or Dark setting. Only this phone changes.</p>
    </section>
  );
}

/** What Plan Settings does to the open budget besides its formats, each in a sheet of its own. */
export type BudgetAct = 'export' | 'rename' | 'versions' | 'delete';

export function BudgetActs({ onAct }: { onAct: (act: BudgetAct) => void }) {
  return (
    <>
      <section className="ios-section">
        <div className="ios-group">
          <button type="button" className="ios-row tinted" onClick={() => onAct('rename')}>
            Rename Budget
          </button>
          <button type="button" className="ios-row tinted" onClick={() => onAct('export')}>
            Export
          </button>
          <button type="button" className="ios-row tinted" onClick={() => onAct('versions')}>
            Load Another Version
          </button>
        </div>
      </section>
      <section className="ios-section">
        <div className="ios-group">
          <button type="button" className="ios-row destructive" onClick={() => onAct('delete')}>
            Delete Budget
          </button>
        </div>
      </section>
    </>
  );
}

/**
 * The budget's name, shown, and its formats, chosen from the same menus as a new budget's (format-rows.tsx), for every
 * device. `onFormats` is the open budget's setFormats.
 */
export function PlanPage({
  name,
  currency,
  loaded,
  onFormats,
}: {
  name: string;
  currency: Currency;
  loaded: boolean;
  onFormats: (f: Formats) => Promise<Saved>;
}) {
  const [asking, setAsking] = useState<{ next: Formats; warning: string } | null>(null);
  // What was just chosen, shown while it is saved.
  const [saving, setSaving] = useState<Formats | null>(null);
  const [problem, setProblem] = useState('');
  if (!loaded) {
    return (
      <section className="ios-section">
        <p className="ios-section-footer">Open the budget once to load its settings.</p>
      </section>
    );
  }
  const formats = formatsOf(currency);
  const save = async (next: Formats) => {
    setSaving(next);
    setProblem('');
    try {
      const saved = await onFormats(next);
      if (!saved.saved) setProblem(failureWords(saved.problem));
    } catch (e) {
      setProblem(failureWords(e));
    }
    setSaving(null);
  };
  const choose = (next: Formats) => {
    if (saving) return;
    const warning = roundingWarning(formats, next);
    if (warning) setAsking({ next, warning });
    else void save(next);
  };
  return (
    <>
      <section className="ios-section">
        <div className="ios-group">
          <div className="ios-row">
            <span className="ios-row-label">Name</span>
            <span className="ios-row-value strong">{name}</span>
          </div>
        </div>
      </section>
      <FormatRows
        heading="Formats"
        formats={saving ?? formats}
        onChange={choose}
        note="How amounts and dates are written. Changes apply on every device; changing the currency doesn’t convert any amounts."
      />
      {problem && (
        <p className="ios-section-footer warning" role="alert">
          {problem}
        </p>
      )}
      <ActionSheet
        open={asking !== null}
        title={asking?.warning}
        action="Change Currency"
        onAction={() => {
          if (asking) void save(asking.next);
          setAsking(null);
        }}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}

const KIND_LABEL: Record<DeviceKind, string> = {
  desktop: 'YNAB4 on a computer',
  'ynab-app': "YNAB's phone app",
  ours: 'Dollar Duty',
  other: 'Other',
};
// Measured on real YNAB 4: the shortcut opens "Compact your budget"; Compact
// Budget moves the budget to a new data folder where every device registers again.
const COMPACT =
  'sync every device, including this one, and check YNAB4 on your computer shows their changes. Then in YNAB4 press Command-Option-Shift-C (Ctrl+Alt+Shift+C on Windows) and choose Compact Budget. Each device takes a new one when it next syncs.';

/** The Settings row's value: devices used of YNAB 4's 26, or a dash before the first sync. */
export function devicesValue(usage: LetterUsage): string {
  return usage.used ? `${usage.used} of ${usage.limit}` : '—';
}

/** What to tell the person once few device letters are left, or null while there are plenty. */
export function lettersWarning(usage: LetterUsage): string | null {
  if (usage.level === 'ok') return null;
  if (usage.level === 'full')
    return `All ${usage.limit} devices are used, so YNAB4 on a new computer can't open this budget. To free the unused ones, ${COMPACT}`;
  return `${usage.used} of ${usage.limit} devices are used. When all ${usage.limit} are, YNAB4 on a new computer can't open this budget. To free the unused ones, ${COMPACT}`;
}

/** Every device in the budget, by letter (docs/sync/05-single-writer.md, W2). */
export function DevicesPage({ usage }: { usage: LetterUsage }) {
  if (!usage.used) {
    return (
      <section className="ios-section">
        <p className="ios-section-footer">Sync once to see the devices in this budget.</p>
      </section>
    );
  }
  const warning = lettersWarning(usage);
  return (
    <section className="ios-section">
      {warning && (
        <p className="ios-section-header warning" role="alert">
          {warning}
        </p>
      )}
      <div className="ios-group">
        {usage.devices.map((d) => (
          <div key={d.letter} className="ios-row">
            <span className="ios-row-label device-letter">{d.letter}</span>
            <span className="ios-row-text grow">
              <span className="ios-row-title">{d.name}</span>
              <span className="ios-row-subtitle">
                {d.thisBrowser ? `${KIND_LABEL[d.kind]}, this browser` : KIND_LABEL[d.kind]}
              </span>
            </span>
          </div>
        ))}
      </div>
      <p className="ios-section-footer">
        YNAB4 allows {usage.limit} devices per budget and never frees one. Each computer, YNAB's phone app, and each
        browser or Home Screen copy of Dollar Duty takes one.
      </p>
    </section>
  );
}

/** The Bank Import row's value: Off, or how many of this budget's accounts are linked. */
export function bankValue(budget: string): string {
  const state = readBank(deviceStorage());
  if (!state.access) return BANK_WORDS.off;
  const n = Object.keys(linksOf(state, budget)).length;
  return n === 1 ? '1 Linked' : `${n} Linked`;
}

/**
 * Bank Import (docs/bank-import.md): the SimpleFIN setup token, claimed and kept on this phone only, and each bank
 * account linked to an account of this budget. Desktop's Settings → Bank import has the same.
 */
export function BankPage({ path: budget, accounts }: { path: string; accounts: readonly Account[] }) {
  const [state, setState] = useState<BankState>(() => readBank(deviceStorage()));
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const links = linksOf(state, budget);
  const run = async (work: () => Promise<BankState>) => {
    setBusy(true);
    setProblem('');
    try {
      setState(await work());
      setToken('');
    } catch (e) {
      setProblem(
        e instanceof BankProblem ? e.message : 'SimpleFIN couldn’t be reached. Check your connection and try again.',
      );
      setState(readBank(deviceStorage()));
    }
    setBusy(false);
  };
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? BANK_WORDS.notLinked;
  return (
    <>
      <section className="ios-section">
        <p className="ios-section-footer">{BANK_WORDS.about}</p>
        {!state.access ? (
          <div className="ios-group">
            <label className="ios-row">
              <input
                className="ios-field"
                type="password"
                autoComplete="off"
                spellCheck={false}
                aria-label={BANK_WORDS.token}
                placeholder={BANK_WORDS.token}
                value={token}
                onInput={(e) => setToken(e.currentTarget.value)}
              />
            </label>
            <button
              type="button"
              className="ios-row tinted"
              disabled={busy || !token.trim()}
              onClick={() => void run(() => connectBank(token))}
            >
              <span className="ios-row-label grow">{busy ? BANK_WORDS.connecting : BANK_WORDS.connect}</span>
            </button>
          </div>
        ) : (
          <div className="ios-group">
            <div className="ios-row">
              <span className="ios-row-label grow">{BANK_WORDS.connected}</span>
            </div>
            <button type="button" className="ios-row tinted" disabled={busy} onClick={() => void run(refreshBank)}>
              <span className="ios-row-label grow">{BANK_WORDS.refresh}</span>
            </button>
            <button
              type="button"
              className="ios-row destructive"
              disabled={busy}
              onClick={() => setState(disconnectBank())}
            >
              <span className="ios-row-label grow">{BANK_WORDS.disconnect}</span>
            </button>
          </div>
        )}
        {problem && (
          <p className="ios-section-footer warning" role="alert">
            {problem}
          </p>
        )}
      </section>
      {state.access && (
        <section className="ios-section">
          <h3 className="ios-section-header">{BANK_WORDS.linked}</h3>
          {state.accounts.length === 0 ? (
            <p className="ios-section-footer">{BANK_WORDS.noAccounts}</p>
          ) : (
            <>
              <div className="ios-group">
                {state.accounts.map((b) => {
                  const linked = Object.keys(links).find((id) => links[id] === b.id) ?? '';
                  return (
                    <SelectRow
                      key={b.id}
                      label={bankLabel(b)}
                      value={linked}
                      shown={linked ? name(linked) : BANK_WORDS.notLinked}
                      onChange={(next) =>
                        setState(
                          next ? setBankLink(budget, next, b.id) : linked ? setBankLink(budget, linked, null) : state,
                        )
                      }
                    >
                      <option value="">{BANK_WORDS.notLinked}</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </SelectRow>
                  );
                })}
              </div>
              <p className="ios-section-footer">{BANK_WORDS.linkHelp}</p>
            </>
          )}
        </section>
      )}
    </>
  );
}
