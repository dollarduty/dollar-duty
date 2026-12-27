// What the browser hands the page: the budget's Env and the device the screens read. They are made together because
// they share one settings store: sign-in writes the app key into it before the browser leaves for Dropbox.
import type { Env } from '../../engine/budget/session';
import type { Device } from '../../engine/prefs/device';

export interface Phone {
  env: Env;
  device: Device;
  /** Whether the browser refused localStorage (site data blocked) and the phone is keeping storage in memory only. */
  readonly storageBlocked: boolean;
}
