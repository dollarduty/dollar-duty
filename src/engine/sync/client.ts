// Which device files this app wrote. A device file says who it is with `clientId`, never with the app's name, so the
// app can be renamed without losing its own devices (docs: TODO.md, "Write down the YNAB 4 format").

import type { DeviceFile } from './formats';

/** Stamped into every device file this app writes. Never change it: a device carrying another value is not ours. */
export const CLIENT_ID = 'bb4afeb9-33c5-4050-8119-719b50ce7e3e';

/** What the device file shows people (YNABVersion). Display only: nothing compares it. */
export const APP_NAME = 'Dollar Duty';

/** A device file this app wrote. Desktop reads only the fields it knows and rewrites only its own file. */
export const isOurDevice = (d: Pick<DeviceFile, 'clientId'>): boolean => d.clientId === CLIENT_ID;
