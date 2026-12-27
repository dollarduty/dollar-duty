// Settings, laid out as claude.ai's: a window over the page you were on, a search and the sections at its start, and one
// section at a time beside them, each setting a line with its control at the end. The settings are the phone's for this
// browser and budget: sync, the look, autofill, the default account, this device's name in YNAB 4, exports (desktop's
// File → Export, into the budget's Exports folder in Dropbox or downloaded here), the budget's earlier versions
// (desktop's Load Another Version, which asks first), and the version. The section is in the address
// (/settings/export), so a menu can open one and a reload keeps it.
import { createContext, type ReactNode, useContext, useEffect, useId, useRef, useState } from 'react';
import icon from '../../assets/brand/icon.svg';
import type { ExportKind } from '../../engine/budget/reports';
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
} from '../../engine/edit';
import type { Appearance, Prefs } from '../../engine/prefs';
import { sourceApp } from '../../engine/words/import-tour';
import { failureWords, problemWords } from '../../engine/words/problem';
import { sinceLabel } from '../../engine/words/since';
import { useBudgets, useDevice, useOpenBudget, useView } from '../data/context';
import { Button, Confirm, Dialog, Icon, SearchField, Stack, Text } from '../kit';
import { cardId, SETTINGS_GROUPS, SETTINGS_SECTIONS, type SettingsSection } from '../model/settings-sections';
import { download } from '../ui/download';
import { navigate } from '../ui/router';
import { FieldSelect, FormatFields } from './FormatFields';
import { keptTour, markTour } from './import-tour-store';

type Backups = Awaited<ReturnType<ReturnType<typeof useOpenBudget>['backups']>>;

/** The cards shown: the section's, or those a search found. The rest stay drawn but hidden, so a search can read their
 *  words and a half-typed field is kept. */
const Shown = createContext<readonly string[]>([]);

function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = cardId(title);
  return (
    <section
      data-settings-card={id}
      className="dd-settings-card"
      aria-label={title}
      hidden={!useContext(Shown).includes(id)}
    >
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** A setting: what it is for, then its control at the line's end. `plain` words name the control; the rest explain it. */
function Line({ words, plain, children }: { words: ReactNode; plain?: boolean; children: ReactNode }) {
  return (
    <div className="dd-settings-line">
      <Text style={plain ? undefined : subdued}>{words}</Text>
      {children}
    </div>
  );
}

function Check({
  words,
  help,
  on,
  onChange,
}: {
  words: string;
  help?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const helpId = useId();
  return (
    <div className="dd-settings-check">
      <label className="dd-settings-line">
        {words}
        <input
          type="checkbox"
          checked={on}
          aria-describedby={help && helpId}
          onChange={(e) => onChange(e.target.checked)}
        />
      </label>
      {help && (
        <Text id={helpId} style={subdued}>
          {help}
        </Text>
      )}
    </div>
  );
}

const subdued = { color: 'var(--d-muted)' };
const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'Same as the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** "Mar 3, 2026 at 6:40 PM", or today's or yesterday's, as the phone words a backup. */
function versionLabel(at: Date, now = new Date()): string {
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = new Date(now);
  if (day.toDateString() === at.toDateString()) return `Today at ${time}`;
  day.setDate(day.getDate() - 1);
  if (day.toDateString() === at.toDateString()) return `Yesterday at ${time}`;
  return `${at.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${time}`;
}

export function SettingsWindow({
  section = SETTINGS_SECTIONS[0].id,
  onSection,
  onClose,
}: {
  section?: SettingsSection;
  onSection: (section: SettingsSection) => void;
  onClose: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState('');
  const [found, setFound] = useState<readonly string[] | null>(null);
  const search = (typed: string) => {
    setFind(typed);
    const q = typed.trim().toLowerCase();
    const words = (card: string) => body.current?.querySelector(`[data-settings-card="${card}"]`)?.textContent ?? '';
    setFound(
      q
        ? SETTINGS_SECTIONS.flatMap((s) => s.cards.filter((c) => `${s.name} ${words(c)}`.toLowerCase().includes(q)))
        : null,
    );
    body.current?.scrollTo?.({ top: 0 });
  };
  const go = (id: SettingsSection) => {
    search('');
    onSection(id);
  };
  return (
    <Dialog title="Settings" width={940} className="dd-settings" onClose={onClose}>
      <div className="dd-settings-parts">
        <nav className="dd-settings-nav" aria-label="Settings sections">
          <SearchField label="Search settings" placeholder="Search" value={find} onChange={search} />
          {SETTINGS_GROUPS.map((group) => (
            <div key={group[0].id} className="dd-settings-group">
              {group.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="k-layer"
                  aria-current={(!found && s.id === section) || undefined}
                  onClick={() => go(s.id)}
                >
                  <Icon name={s.icon} size={16} />
                  {s.name}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard must reach it */}
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings a form's look and name; this is only the part that scrolls */}
        <div
          ref={body}
          role="group"
          className="dd-settings-body"
          aria-label={found ? 'Settings found' : SETTINGS_SECTIONS.find((s) => s.id === section)?.name}
          tabIndex={0}
        >
          <Shown value={found ?? SETTINGS_SECTIONS.find((s) => s.id === section)?.cards ?? []}>
            <Cards />
          </Shown>
          {found?.length === 0 && (
            <p role="status" className="dd-none-found">
              No settings match “{find.trim()}”.
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** Every setting, in the order of the sections that hold them (model/settings-sections.ts). */
function Cards() {
  const view = useView();
  const open = useOpenBudget();
  const budgets = useBudgets();
  const { settings } = useDevice();
  const [prefs, setPrefs] = useState(() => settings.prefs.get());
  const [appearance, setAppearance] = useState(() => settings.appearance.get());
  // The title bar's light-and-dark button changes the same choice: keep the menu showing it.
  useEffect(() => settings.appearance.subscribe(() => setAppearance(settings.appearance.get())), [settings]);
  const [deviceName, setDeviceName] = useState(() => budgets.deviceName());
  const [exported, setExported] = useState('');
  const [backups, setBackups] = useState<Backups | null>(null);
  const [backupProblem, setBackupProblem] = useState('');
  const [asking, setAsking] = useState<{ backup: Backups[number]; at: HTMLElement } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const { status, waiting } = view;
  const tour = keptTour(open.path);
  const syncing = status.kind === 'syncing';
  useEffect(() => settings.shared.onAdopted(() => setPrefs(settings.prefs.get())), [settings]);
  const setPref = (patch: Partial<Prefs>) => {
    settings.prefs.set(patch);
    setPrefs(settings.prefs.get());
  };
  const autofill = (patch: Partial<typeof prefs.autofill>) => setPref({ autofill: { ...prefs.autofill, ...patch } });
  const exportAs = async (kind: ExportKind, to: 'dropbox' | 'download') => {
    const files = open.export(kind);
    if (to === 'download') return download(files);
    setExported('Saving…');
    try {
      setExported(`Saved to ${await open.saveExports(files)}`);
    } catch (e) {
      const words = failureWords(e);
      setExported(words === 'Saving to Dropbox needs a connection.' ? `${words} Download the files instead.` : words);
    }
  };
  useEffect(() => {
    let live = true;
    open.backups().then(
      (b) => live && setBackups(b),
      (e: unknown) => {
        if (!live) return;
        setBackups([]);
        setBackupProblem(`The backups could not be listed. ${failureWords(e)}`.trim());
      },
    );
    return () => {
      live = false;
    };
  }, [open]);

  return (
    <>
      <Card title="Budget">
        <Text>
          <strong>{view.name}</strong> is kept in your Dropbox and syncs with every device that opens it, YNAB4
          included.
        </Text>
        <Line
          words={`${syncing ? 'Syncing…' : `Last sync: ${sinceLabel(status.lastSync)}`} · ${waiting === 0 ? 'Nothing waiting to upload' : `${waiting} waiting to upload`}`}
        >
          <Button isDisabled={syncing} onPress={() => void open.sync()}>
            Sync now
          </Button>
        </Line>
        {status.problem && <Text style={{ color: 'var(--d-neg-fg)' }}>{problemWords(status.problem)}</Text>}
        {view.irregular.length > 0 && (
          <Text style={{ color: 'var(--d-warn-fg)' }}>
            {view.irregular.length} amounts in this budget aren’t whole cents; YNAB4 on your computer would round them.
          </Text>
        )}
        {tour && (
          <Line words={`Imported from ${sourceApp(tour.app).name} in this browser.`}>
            <Button
              onPress={() => {
                markTour(open.path, false);
                navigate({ page: 'budget' });
              }}
            >
              Show how the numbers compare
            </Button>
          </Line>
        )}
      </Card>

      <PlanCard />

      <Card title="Autofill">
        <Text style={subdued}>What picking a payee fills in. Kept with this budget on all your devices.</Text>
        {(['category', 'memo', 'amount'] as const).map((k) => (
          <Check
            key={k}
            words={k[0].toUpperCase() + k.slice(1)}
            on={prefs.autofill[k]}
            onChange={(on) => autofill({ [k]: on })}
          />
        ))}
      </Card>

      <Card title="Register">
        <Check
          words="Save transaction on Enter"
          help="Enter saves the transaction and closes the new row instead of starting another."
          on={prefs.saveOnEnter}
          onChange={(on) => setPref({ saveOnEnter: on })}
        />
        <Check
          words="Deselect transactions on save"
          help="The register clears its selected rows after a change is saved."
          on={prefs.deselectOnSave}
          onChange={(on) => setPref({ deselectOnSave: on })}
        />
        <Text style={subdued}>Both are kept with this budget on all your devices.</Text>
      </Card>

      <Card title="Default account">
        <Line words="The account a new transaction starts in.">
          <FieldSelect
            label="Default account"
            value={view.defaultAccount ?? ''}
            options={[{ value: '', label: 'Last used' }, ...view.accounts.map((a) => ({ value: a.id, label: a.name }))]}
            onChange={(id) => open.setDefaultAccount(id || null)}
          />
        </Line>
      </Card>

      <Card title="Appearance">
        <Line words="Shared with the phone view in this browser.">
          <FieldSelect<Appearance>
            label="Appearance"
            value={appearance}
            options={APPEARANCES}
            onChange={(next) => {
              settings.appearance.set(next);
              setAppearance(settings.appearance.get());
            }}
          />
        </Line>
      </Card>

      <BankCard />

      <Card title="Export">
        <Text style={subdued}>
          Desktop’s File → Export: every transaction, or the budget, into the Exports folder beside the budget in
          Dropbox, or downloaded here.
        </Text>
        {(
          [
            ['csv', 'Transactions (CSV)'],
            ['qif', 'Transactions (QIF)'],
            ['budget-csv', 'Budget (CSV)'],
          ] as const
        ).map(([kind, label]) => (
          <Line key={kind} words={label} plain>
            <Button onPress={() => void exportAs(kind, 'dropbox')}>Save to Dropbox</Button>
            <Button variant="bare" onPress={() => void exportAs(kind, 'download')}>
              Download
            </Button>
          </Line>
        ))}
        {exported && <Text style={subdued}>{exported}</Text>}
      </Card>

      <Card title="Earlier versions">
        <Text style={subdued}>
          Desktop’s Load Another Version: the budget’s backups in Dropbox, newest first. Every device then loads the one
          picked; what they had not synced is lost.
        </Text>
        {backupProblem && <Text style={{ color: 'var(--d-neg-fg)' }}>{backupProblem}</Text>}
        {backups === null ? (
          <Text style={subdued}>Reading Dropbox…</Text>
        ) : backups.length === 0 ? (
          !backupProblem && <Text style={subdued}>No backups yet.</Text>
        ) : (
          backups.map((b) => (
            <BackupRow
              key={b.file}
              label={`${versionLabel(b.time)} · device ${b.letter}`}
              disabled={restoring}
              onRestore={(at) => setAsking({ backup: b, at })}
            />
          ))
        )}
      </Card>

      <Card title="This device">
        <Line words={`Device ${view.device || '(assigned at the first sync)'}`}>
          <input
            aria-label="Device name"
            className="k-field"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            onBlur={() => {
              if (deviceName.trim() && deviceName.trim() !== budgets.deviceName())
                budgets.setDeviceName(deviceName.trim());
              setDeviceName(budgets.deviceName());
            }}
          />
        </Line>
        <Text style={subdued}>
          Other Dollar Duty devices on this budget show this name. YNAB4 doesn’t show device names. The next sync
          publishes a new name.
        </Text>
      </Card>

      <Card title="About">
        <Stack row gap={10} align="center">
          <img className="dd-mark brand-icon" src={icon} alt="" width={24} height={24} />
          <Text style={subdued}>{`Dollar Duty ${__APP_VERSION__} (${__APP_COMMIT__})`}</Text>
        </Stack>
      </Card>

      {asking && (
        <Confirm
          triggerRef={{ current: asking.at }}
          message={`Load the version from ${versionLabel(asking.backup.time)}? Every device will load it, and changes not yet synced on another device will be lost.`}
          okText="Load"
          onConfirm={() => {
            const b = asking.backup;
            setAsking(null);
            setRestoring(true);
            open.restore(b).then(
              () => setRestoring(false),
              (e: unknown) => {
                setRestoring(false);
                setBackupProblem(`This version could not be loaded. ${failureWords(e)}`.trim());
              },
            );
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}

/**
 * Desktop's Budget Properties: the currency and how money and dates are written, from the same menus as a new budget's
 * (FormatFields), for every device.
 */
function PlanCard() {
  const view = useView();
  const open = useOpenBudget();
  const [asking, setAsking] = useState<{ next: Formats; warning: string } | null>(null);
  // What was just chosen, shown while it is saved.
  const [saving, setSaving] = useState<Formats | null>(null);
  const [problem, setProblem] = useState('');
  const fieldsRef = useRef<HTMLDivElement>(null);
  const formats = formatsOf(view.currency);
  const save = async (next: Formats) => {
    setSaving(next);
    setProblem('');
    try {
      const saved = await open.setFormats(next);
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
    <Card title="Plan settings">
      <Text style={subdued}>
        How amounts and dates are written. Changes apply on every device; changing the currency doesn’t convert any
        amounts.
      </Text>
      <div ref={fieldsRef} className="dd-fields">
        <FormatFields formats={saving ?? formats} onChange={choose} />
      </div>
      {problem && (
        <Text role="alert" style={{ color: 'var(--d-neg-fg)' }}>
          {problem}
        </Text>
      )}
      {asking && (
        <Confirm
          triggerRef={fieldsRef}
          message={asking.warning}
          okText="Change currency"
          onConfirm={() => {
            void save(asking.next);
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </Card>
  );
}

/**
 * Bank Import (docs/bank-import.md): the SimpleFIN setup token, claimed and kept in this browser only, and each bank
 * account linked to an account of this budget. The phone's Settings → Bank Import has the same.
 */
function BankCard() {
  const view = useView();
  const open = useOpenBudget();
  const [state, setState] = useState<BankState>(() => readBank(deviceStorage()));
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const links = linksOf(state, open.path);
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
  return (
    <Card title={sentence(BANK_WORDS.setting)}>
      <Text style={subdued}>{BANK_WORDS.about}</Text>
      {!state.access ? (
        <div className="dd-settings-line">
          <input
            className="k-field"
            aria-label={sentence(BANK_WORDS.token)}
            placeholder={sentence(BANK_WORDS.token)}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <Button
            variant="primary"
            isDisabled={busy || !token.trim()}
            onPress={() => void run(() => connectBank(token))}
          >
            {busy ? BANK_WORDS.connecting : BANK_WORDS.connect}
          </Button>
        </div>
      ) : (
        <>
          <Line words={BANK_WORDS.connected} plain>
            <Button isDisabled={busy} onPress={() => void run(refreshBank)}>
              {sentence(BANK_WORDS.refresh)}
            </Button>
            <Button isDisabled={busy} onPress={() => setState(disconnectBank())}>
              {BANK_WORDS.disconnect}
            </Button>
          </Line>
          {state.accounts.length === 0 ? (
            <Text style={subdued}>{BANK_WORDS.noAccounts}</Text>
          ) : (
            <>
              <Text style={subdued}>{BANK_WORDS.linkHelp}</Text>
              {state.accounts.map((b) => {
                const linked = Object.keys(links).find((id) => links[id] === b.id) ?? '';
                return (
                  <Line key={b.id} words={<bdi>{bankLabel(b)}</bdi>} plain>
                    <FieldSelect
                      label={`${sentence(BANK_WORDS.linked)}: ${bankLabel(b)}`}
                      value={linked}
                      options={[
                        { value: '', label: sentence(BANK_WORDS.notLinked) },
                        ...view.accounts.map((a) => ({ value: a.id, label: a.name })),
                      ]}
                      onChange={(next) =>
                        setState(
                          next
                            ? setBankLink(open.path, next, b.id)
                            : linked
                              ? setBankLink(open.path, linked, null)
                              : state,
                        )
                      }
                    />
                  </Line>
                );
              })}
            </>
          )}
        </>
      )}
      {problem && <Text style={{ color: 'var(--d-neg-fg)' }}>{problem}</Text>}
    </Card>
  );
}

const sentence = (words: string) => words.replace(/(?<=\S )([A-Z])(?=[a-z])/g, (c) => c.toLowerCase());

function BackupRow({
  label,
  disabled,
  onRestore,
}: {
  label: string;
  disabled: boolean;
  onRestore: (at: HTMLElement) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Line words={label} plain>
      <Button
        ref={button}
        variant="bare"
        isDisabled={disabled}
        onPress={() => button.current && onRestore(button.current)}
      >
        Load this version
      </Button>
    </Line>
  );
}
