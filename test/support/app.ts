// What src/main.tsx gives the app, so a test renders the app as the phone does: one budget made from this browser.
// Load it after the test has set the URL (`?demo`), as the app reads that when it loads.
import { createElement, type FunctionComponent } from 'react';
import type { Budget } from './one-budget';
import { createBudget } from './one-budget';
import { createEnv } from '../../src/adapters/browser';
import { startAppearance as paintAppearance } from '../../src/ui/shell/appearance';
import { installIos, installStatusBar } from '../../src/ui/kit';
import type { Device } from '../../src/engine/prefs/device';

installIos();
const statusBar = installStatusBar();

/** The look as main.tsx paints it: the status bar color goes to the iOS layer. */
export const startAppearance = (settings: Parameters<typeof paintAppearance>[0]) =>
  paintAppearance(settings, statusBar.set);
const { env, device } = createEnv();
const budget = createBudget(env);

/** `App`, rendered the way the entry renders it: this browser's device and the budget. */
export const appTree = (App: FunctionComponent<{ budgets: Budget; device: Device }>) =>
  createElement(App, { budgets: budget, device });
