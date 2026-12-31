// The phone the app runs on, as the screens see it: its settings and look, whether the app ships its own Dropbox key, and
// whether the browser keeps what this phone holds. The data only: the React bindings that hand it to the screens are in
// src/ui/context.
import type { BankImport } from '../bank';
import type { Settings } from './index';
import type { Site } from './site';
import type { DeviceView } from './view';

/** The phone's Dropbox account, where the budget folders are. Signing in and out is the shell's, not the budget's. */
export interface Account {
  /** The self-hosted server's account (src/adapters/browser/server.ts): signIn takes its password, not an app key, and stays on this page. */
  byPassword?: true;
  /** Whether this phone is signed in to Dropbox. */
  signedIn(): boolean;
  /** Whether Dropbox ended this device’s session (refresh or token refused), rather than the person signing out. */
  accessEnded(): boolean;
  /** The Dropbox account's email. Rejects while it cannot be read, such as offline. */
  email(): Promise<string>;
  /** Leaves for Dropbox's sign-in page, with this app key. Coming back finishes the sign-in: see finishSignIn. */
  signIn(appKey: string): Promise<void>;
  /** Finishes a sign-in Dropbox has just sent the person back from: true if one completed. */
  finishSignIn(): Promise<boolean>;
  signOut(): void;
  /** Removes everything the app keeps in this browser: what waits to sync, the budgets' copies, settings and choices. */
  forgetBrowser(): Promise<void>;
}

export interface Device {
  /** Settings and the look kept on this phone. */
  settings: Settings;
  /** The Dropbox account the budget folders are in. */
  account: Account;
  /** Import from Bank: its connection and links are kept on this device, never in the budget. */
  bank: BankImport;
  /** Whether the app ships with its own Dropbox app key, so the sign-in screen doesn't ask for one. */
  builtInAppKey: boolean;
  /** Whether the browser keeps what this phone holds: true granted, false refused, null not asked. Read only; the browser asks. */
  storageKept(): boolean | null;
  /** Which view this device gets, phone or desktop, and the person's override. */
  view: DeviceView;
  /** Where each view lives on this origin (site.ts): one sign-in for both. */
  site: Site;
}
