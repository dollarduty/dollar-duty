// The pages Settings pushes, by name: the budget's settings, appearance, help, the list of budgets, then Dropbox folders by path.
import { type ReactNode, type RefObject, useSyncExternalStore } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import { BANK_WORDS } from '../../../engine/edit';
import { FEEDBACK_SEND } from '../../../feedback/send';
import { budgetEntry } from '../../../views/budget-actions';
import { HELP_WORDS } from '../../../views/help';
import { WHATS_NEW } from '../../../views/whats-new';
import { useDevice, useOpenBudget } from '../../context';
import { BudgetChoices, Check, FolderChoices, folderHeading } from '../pickers/budget-picker';
import { ImportBudgetPages } from '../pickers/import-budget';
import { NewBudgetForm } from '../pickers/new-budget';
import { FeedbackPage } from './feedback-page';
import { HelpPage } from './help-page';
import { InstallGuideContent } from './install-guide';
import { installPlatformNow } from './ios-install';
import { REPORT, ReportForm } from './report-problem';
import { AppearancePage, BankPage, type BudgetAct, BudgetActs, DevicesPage, PlanPage } from './settings-pages';
import { WhatsNewPage } from './whats-new-page';

export type SettingsPageName =
  | 'plan'
  | 'bank'
  | 'appearance'
  | 'account'
  | 'budgets'
  | 'new-budget'
  | 'import-budget'
  | 'devices'
  | 'help'
  | 'feedback'
  | 'report'
  | 'whats-new'
  | 'install'
  | `folder:${string}`;

interface PageProps {
  page: SettingsPageName;
  view: BudgetView;
  push: (page: SettingsPageName) => void;
  /** A budget picked from the list: opened, or gone back to when it is the open one. */
  onPick: (path: string) => void;
  /** A budget just made or brought over: opened. */
  onOpen: (path: string) => void;
  onAct: (act: BudgetAct) => void;
  /** The pages on show were reached through the import. */
  fromImport: boolean;
  importBusy: RefObject<boolean>;
}

export function SettingsPage(props: PageProps) {
  const { page, push, onOpen, importBusy } = props;
  if (page === 'import-budget')
    return (
      <ImportBudgetPages
        onImported={onOpen}
        onOpenYnab4={() => push('folder:/')}
        onBusyChange={(busy) => {
          importBusy.current = busy;
        }}
      />
    );
  const { heading, content } = pageOf(props);
  return (
    <ios-page data-page={page} heading={heading}>
      <div className={page === 'install' ? 'ios-page-body ios-install-body' : 'ios-page-body'}>{content}</div>
    </ios-page>
  );
}

function pageOf({ page, view, push, onPick, onOpen, onAct, fromImport }: PageProps): {
  heading: string;
  content: ReactNode;
} {
  const shown = (heading: string, content: ReactNode) => ({ heading, content });
  switch (page) {
    case 'account':
      return shown('Default Account', <DefaultAccountPage view={view} />);
    case 'plan':
      return shown('Plan Settings', <Plan view={view} onAct={onAct} />);
    case 'bank':
      return shown(BANK_WORDS.setting, <BankPage path={view.path} accounts={view.accounts} />);
    case 'devices':
      return shown('Devices', <DevicesPage usage={view.devices} />);
    case 'appearance':
      return shown('Appearance', <Appearance />);
    case 'help':
      return shown(HELP_WORDS.help, <HelpPage onOpen={push} />);
    case 'feedback':
      return shown(FEEDBACK_SEND, <FeedbackPage />);
    case 'report':
      return shown(REPORT, <ReportForm />);
    case 'whats-new':
      return shown(WHATS_NEW, <WhatsNewPage />);
    case 'budgets':
      return shown(
        'Budgets',
        <BudgetChoices
          current={view.path}
          onPick={onPick}
          onChooseFolder={() => push('folder:/')}
          onCreate={() => push('new-budget')}
          onImport={() => push('import-budget')}
        />,
      );
    case 'new-budget':
      return shown(budgetEntry('new').heading, <NewBudgetForm onCreated={onOpen} />);
    case 'install':
      return shown('Install Dollar Duty', <InstallGuide />);
    default: {
      const path = page.slice('folder:'.length);
      return shown(
        folderHeading(path),
        <FolderChoices
          path={path}
          current={view.path}
          fromImport={fromImport}
          onPick={onPick}
          onOpen={(to) => push(`folder:${to}`)}
        />,
      );
    }
  }
}

function InstallGuide() {
  const platform = installPlatformNow();
  return platform && <InstallGuideContent platform={platform} />;
}

function Appearance() {
  const { settings } = useDevice();
  const choice = useSyncExternalStore(settings.appearance.subscribe, settings.appearance.get);
  return <AppearancePage choice={choice} onChoose={settings.appearance.set} />;
}

function Plan({ view, onAct }: { view: BudgetView; onAct: (act: BudgetAct) => void }) {
  const open = useOpenBudget();
  return (
    <>
      <PlanPage name={view.name} currency={view.currency} loaded={view.loaded} onFormats={open.setFormats} />
      {view.loaded && <BudgetActs onAct={onAct} />}
    </>
  );
}

function DefaultAccountPage({ view }: { view: BudgetView }) {
  const open = useOpenBudget();
  return (
    <section className="ios-section">
      <div className="ios-group">
        {[{ id: null, name: 'Last Used' }, ...view.accounts].map((a) => (
          <button
            type="button"
            key={a.id ?? 'last'}
            className="ios-row"
            aria-current={(view.defaultAccount ?? null) === a.id ? 'true' : undefined}
            onClick={() => open.setDefaultAccount(a.id)}
          >
            <span className="ios-row-label grow">{a.name}</span>
            {(view.defaultAccount ?? null) === a.id && <Check />}
          </button>
        ))}
      </div>
      <p className="ios-section-footer">
        The account a new transaction starts in. “Last Used” follows the one you saved to last.
      </p>
    </section>
  );
}
