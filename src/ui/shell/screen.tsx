import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BudgetView, OpenBudget } from '../../engine/budget/session';
import { starterOf } from '../../engine/prefs/starter';
import { failureWords } from '../../engine/words/problem';
import { noteScreen } from '../sheets/settings/report-problem';
import { arrive, useBudget, useDevice, useUiMemory } from '../context';
import { AccountsTab } from '../tabs/accounts/accounts-view';
import { ActivityTab } from '../tabs/activity/activity-view';
import { Dock, Icon, installAppItem, segmented } from '../kit';
import { BudgetTab } from '../tabs/budget/budget-tab';
import { STARTER_TOUR_SETTING, StarterTour, starterTourSeen } from '../tabs/budget/starter-tour';
import { ReportsTab } from '../tabs/reports/reports-view';
import { VersionsSheet } from '../tabs/budget/versions-sheet';
import { DeleteBudgetSheet, RenameBudgetSheet } from '../tabs/budget/rename-delete';
import { ExportSheet } from '../sheets/entry/export-sheet';
import type { BudgetAct } from '../sheets/settings/settings-pages';
import { SettingsSheet } from '../sheets/settings/settings-sheet';
import { InstallGuideSheet } from '../sheets/settings/install-guide';
import { installPlatformNow } from '../sheets/settings/ios-install';
import { TransactionSheet } from '../sheets/entry/add-transaction';
import type { ReopenEntry } from '../context/saved-entry';
import { Toast, unsyncedWords } from './toast';
import { LeaveNotice } from './leave-notice';
import { UpdateNotice } from './update-notice';
import { atBottom, BAR_BACK, barAtRest, hasRoomToScroll, scrollMotion, startBarMotion } from './tab-bar-motion';
import { canSlide, slideTabs, tabStep } from './tab-slide';

type Tab = 'budget' | 'accounts' | 'activity' | 'reports';

/** The tabs in the tab bar's order, which a switch slides along (tab-slide.ts). */
const TAB_ORDER: readonly Tab[] = ['budget', 'activity', 'accounts', 'reports'];

/** The signed-in app: its four tabs and the sheets over them. Budget pulls down to sync; Settings syncs too. */
export function Main({
  view,
  open,
  onSignOut,
  offline,
}: {
  view: BudgetView;
  open: OpenBudget;
  onSignOut: () => void;
  offline?: { close: () => void } | null;
}) {
  const budgets = useBudget();
  const { settings } = useDevice();
  const [showSettings, setShowSettings] = useState(false);
  // A new starter budget's one-time tour (tabs/budget/starter-tour.tsx): on the Budget tab until finished or skipped.
  const [tourDone, setTourDone] = useState(false);
  // The phone's install guide: offered in every tab's "…" menu and Settings, hidden inside an installed app.
  const [install] = useState(installPlatformNow);
  const [showInstall, setShowInstall] = useState(false);
  const installItem = install ? installAppItem(install, () => setShowInstall(true)) : undefined;
  // A saved transaction reopened after its toast's Undo, from any tab, with the values just entered.
  const [reopened, setReopened] = useState<ReopenEntry | null>(null);
  // The dock the tab bar sits in; the tab on show puts its + there, beside the tab bar.
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const { waiting } = view;
  const memory = useUiMemory();
  // The tab the desktop view was on, when the person came from it (ui-memory.ts arrive); else where it was left.
  const [tab, setTab] = useState<Tab>(() => {
    memory.shownPath = view.path;
    return arrive(memory, view.path);
  });
  // A problem report says which tab it came from.
  useEffect(() => noteScreen(tab), [tab]);
  // How often the tab on show was tapped again: the tab may take it as "back to your first page".
  const [reselected, setReselected] = useState(0);
  const choose = (next: Tab) => {
    if (next === tab) {
      setReselected((n) => n + 1);
      return;
    }
    memory.tab = next;
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
    const step = tabStep(TAB_ORDER, tab, next, rtl);
    setLeaving(step && canSlide() ? { tab, step } : null);
    setTab(next);
  };
  // The tab before stays on the page while it slides out, out of reach, and goes once the slide ends.
  const [leaving, setLeaving] = useState<{ tab: Tab; step: -1 | 1 } | null>(null);
  const pages = useRef(new Map<Tab, HTMLElement>());
  // The + of the tab sliding out goes here, off the page: the tab chosen already has its own in the dock.
  const [noDock] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    const from = leaving && pages.current.get(leaving.tab);
    const to = pages.current.get(tab);
    if (!leaving || !from || !to) return;
    return slideTabs(from, to, leaving.step, () => setLeaving(null));
  }, [leaving, tab]);

  // Activity's category filter, kept for the session per budget, so the tab comes back narrowed as it was left.
  const [categories, setCategories] = useState<ReadonlySet<string>>(
    () => memory.activityCategories.get(view.path) ?? new Set(),
  );
  const chooseCategories = (next: Set<string>) => {
    memory.activityCategories.set(view.path, next);
    setCategories(next);
  };

  // The bar tucks away as the content scrolls down and comes back on a fast scroll up, at the top, at the bottom, or when
  // there is nothing to scroll to (tab-bar-motion.ts). Capture on the document catches every scroller: the page, the Budget list and the sheets.
  const [away, setAway] = useState(false);
  const motion = useRef(startBarMotion);
  useEffect(() => {
    // Collapsing a group changes what there is to scroll to without any scroll event, so the scroller's content is watched too.
    const watching = new ResizeObserver(() => settle());
    let watched: EventTarget | null = null;
    // Where the scroller is, whether it has anything to scroll to (the bottom padding does not count), and whether it is
    // scrolled to its bottom.
    const readRest = (from: EventTarget) => {
      if (from === document) {
        const { scrollHeight } = document.documentElement;
        const top = window.scrollY;
        return {
          top,
          room: hasRoomToScroll(scrollHeight, window.innerHeight, 0),
          bottom: atBottom(top, scrollHeight, window.innerHeight),
        };
      }
      const el = from as Element;
      const paddingBottom = parseFloat(getComputedStyle(el).paddingBottom) || 0;
      const top = el.scrollTop;
      return {
        top,
        room: hasRoomToScroll(el.scrollHeight, el.clientHeight, paddingBottom),
        bottom: atBottom(top, el.scrollHeight, el.clientHeight),
      };
    };
    const settle = () => {
      const from = motion.current.from as EventTarget | null;
      if (!from) return;
      const { top, room, bottom } = readRest(from);
      motion.current = barAtRest(motion.current, top, room, bottom);
      setAway(motion.current.away);
    };
    const onScroll = (e: Event) => {
      const from = e.target as EventTarget;
      // A list still gliding as its tab slides out says nothing of the tab on show.
      if (from instanceof Element && from.closest('.tab-page[inert]')) return;
      const { top, room, bottom } = readRest(from);
      motion.current = barAtRest(scrollMotion(motion.current, from, top, performance.now()), top, room, bottom);
      setAway(motion.current.away);
      if (from !== watched) {
        watching.disconnect();
        const watch =
          from === document
            ? [document.body, document.documentElement]
            : [from as Element, ...(from as Element).children];
        for (const el of watch) watching.observe(el as Element, { box: el === from ? 'content-box' : 'border-box' });
        watched = from;
      }
    };
    const onBack = () => {
      motion.current = { ...motion.current, away: false };
      setAway(false);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    document.addEventListener(BAR_BACK, onBack);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      document.removeEventListener(BAR_BACK, onBack);
      watching.disconnect();
    };
  }, []);
  // A tab opens with the bar back, whatever its scroll position.
  useEffect(() => {
    motion.current = startBarMotion;
    setAway(false);
  }, [tab]);

  const { change } = open;
  // What Settings asked for on the open budget: its sheet comes up once Settings has gone.
  const [acting, setActing] = useState<BudgetAct | null>(null);
  const openSettings = () => setShowSettings(true);
  const tourOpen =
    tab === 'budget' &&
    !tourDone &&
    !showSettings &&
    view.loaded &&
    starterOf(settings).isNew(view.path) &&
    !starterTourSeen(open.settings());
  const finishTour = () => {
    open.keepSettings({ [STARTER_TOUR_SETTING]: true }, {});
    setTourDone(true);
  };

  const page = (shown: Tab) =>
    shown === 'budget' ? (
      <BudgetTab view={view} onChange={change} onSettings={openSettings} installItem={installItem} offline={offline} />
    ) : shown === 'accounts' ? (
      <AccountsTab
        view={view}
        olderRows={open.olderRows}
        search={open}
        reselect={reselected}
        onChange={change}
        onSettings={openSettings}
        installItem={installItem}
      />
    ) : shown === 'reports' ? (
      <ReportsTab view={view} reselect={reselected} onSettings={openSettings} installItem={installItem} />
    ) : (
      <ActivityTab
        view={view}
        olderRows={open.olderRows}
        search={open}
        exporter={open}
        reselect={reselected}
        places={memory.activityPlace}
        categories={categories}
        onCategories={chooseCategories}
        autofill={settings.prefs.get().autofill}
        onAutofill={(autofill) => settings.prefs.set({ autofill })}
        onChange={change}
        onPayeeMode={(id, mode) => open.setPayeeMode(id, mode).then(() => '', failureWords)}
        onSettings={openSettings}
        installItem={installItem}
      />
    );

  return (
    <Dock.Provider value={dock}>
      <div className="screen" inert={tourOpen}>
        {TAB_ORDER.filter((t) => t === tab || t === leaving?.tab).map((t) => (
          <div
            key={t}
            className="tab-page"
            inert={t !== tab}
            ref={(el) => {
              if (el) pages.current.set(t, el);
              else pages.current.delete(t);
            }}
          >
            <Dock.Provider value={t === tab ? dock : noDock}>{page(t)}</Dock.Provider>
          </div>
        ))}

        <div className={away ? 'dock away' : 'dock'} ref={setDock}>
          <nav className="tabbar" ref={segmented}>
            <button type="button" className={tab === 'budget' ? 'on' : ''} onClick={() => choose('budget')}>
              <Icon name="budget" />
              Budget
            </button>
            <button
              type="button"
              className={tab === 'activity' ? 'on' : ''}
              // Said as "Activity 3, waiting to sync" rather than "Activity3": it starts with what is shown, for voice control.
              aria-label={waiting ? `Activity ${waiting}, waiting to sync` : 'Activity'}
              onClick={() => choose('activity')}
            >
              <Icon name="activity" />
              Activity
              {/* A space, so the text a person sees reads "Activity 2", as its name does; the badge is out of flow, so it draws nothing. */}
              {waiting > 0 && ' '}
              {waiting > 0 && <span className="badge">{waiting}</span>}
            </button>
            <button type="button" className={tab === 'accounts' ? 'on' : ''} onClick={() => choose('accounts')}>
              <Icon name="account" />
              Accounts
            </button>
            <button type="button" className={tab === 'reports' ? 'on' : ''} onClick={() => choose('reports')}>
              <Icon name="reports" />
              Reports
            </button>
          </nav>
        </div>

        <Toast budgets={budgets} open={open} onReopen={setReopened} />
        <LeaveNotice
          home={() => {
            if (tab === 'budget') return false;
            choose('budget');
            return true;
          }}
        />
        {!showSettings && <UpdateNotice />}

        {reopened && (
          <TransactionSheet
            key={reopened.entry}
            draft={reopened.draft}
            repeat={reopened.repeat}
            editing={reopened.editing}
            onClose={() => setReopened(null)}
          />
        )}
        {showSettings && (
          <SettingsSheet
            view={view}
            onSync={open.sync}
            onSyncAll={async () => unsyncedWords(await budgets.syncAll()) ?? ''}
            onClose={() => setShowSettings(false)}
            onSwitchBudget={budgets.open}
            onSignOut={onSignOut}
            onBudget={setActing}
          />
        )}
        {showInstall && install && <InstallGuideSheet platform={install} onClose={() => setShowInstall(false)} />}
        {acting === 'export' && <ExportSheet exporter={open} budgetOnly onClose={() => setActing(null)} />}
        {acting === 'rename' && <RenameBudgetSheet view={view} onClose={() => setActing(null)} />}
        {acting === 'versions' && <VersionsSheet budget={open} onClose={() => setActing(null)} />}
        {acting === 'delete' && <DeleteBudgetSheet view={view} onClose={() => setActing(null)} />}
      </div>
      {tourOpen && <StarterTour onDone={finishTour} />}
    </Dock.Provider>
  );
}
