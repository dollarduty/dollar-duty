// Device letters (docs/sync/05-single-writer.md, W).

import type { DeviceFile } from './formats';
import { isOurDevice } from './client';

/** The first letter A..Z not in `used`, which desktop takes too. */
export function firstFreeLetter(used: ReadonlySet<string>): string | null {
  for (let i = 0; i < LETTER_LIMIT; i++) {
    const id = String.fromCharCode(65 + i);
    if (!used.has(id)) return id;
  }
  return null;
}

// A budget has 26 (A–Z). Each device that ever synced holds one and YNAB 4 never frees one, so with
// all 26 taken YNAB 4 on a new computer can't open the budget.
//
// This app can register as a digit instead (0..9), which spends none of the 26: desktop
// only ever hands out A..Z, and it writes only its own <letter>.ydevice. The id stays one character because
// desktop skips any device file with a longer name, and with it that device's diffs.
// Digits sort before A..Z in code-unit and in locale order alike, so desktop agrees with
// vv.ts compareDeviceIds. Not lower case: on Mac and Windows a.ydevice is A.ydevice.

export const LETTER_LIMIT = 26;

/** One of the 26 ids YNAB 4 hands out, as opposed to this app's digits. */
export function isYnabLetter(id: string): boolean {
  return /^[A-Z]$/.test(id);
}

/** One of this app's ids 0..9. */
export function isDigitId(id: string): boolean {
  return /^[0-9]$/.test(id);
}

/** The first digit 0..9 not in `used`. */
export function firstFreeDigit(used: ReadonlySet<string>): string | null {
  for (let i = 0; i < 10; i++) {
    const id = String(i);
    if (!used.has(id)) return id;
  }
  return null;
}

/**
 * The id a new device of this app registers as: with `digits`, only ever a digit, so this app never spends one of YNAB
 * 4's 26 letters (null once all ten are held; exchange.ts then takes over an idle one). Without, the first free letter.
 */
export function pickNewDeviceId(taken: ReadonlySet<string>, digits: boolean): string | null {
  return digits ? firstFreeDigit(taken) : firstFreeLetter(taken);
}

/** From here Settings warns: six installs of headroom while there is still time to act. */
export const WARN_FROM = 20;

export type DeviceKind = 'desktop' | 'ynab-app' | 'ours' | 'other';

export interface DeviceRow {
  letter: string;
  name: string;
  kind: DeviceKind;
  /** The device this browser syncs as. */
  thisBrowser: boolean;
  /** Whether it holds one of YNAB 4's 26 letters (a digit holds none). */
  usesLetter: boolean;
}

export interface LetterUsage {
  /** Of YNAB 4's 26 letters; digit devices are listed but not counted. */
  used: number;
  limit: number;
  level: 'ok' | 'warn' | 'full';
  devices: DeviceRow[];
}

/** As device files describe themselves: desktop "Desktop version: YNAB 4 …", YNAB's app "iOS 3.4.3 (263)". */
export function kindOf(d: Pick<DeviceFile, 'YNABVersion' | 'deviceType' | 'clientId'>): DeviceKind {
  if (isOurDevice(d)) return 'ours';
  const version = d.YNABVersion ?? '';
  if (version.startsWith('Desktop') || (d.deviceType ?? '').startsWith('Desktop')) return 'desktop';
  if (/^(iOS|Android)\b/.test(version)) return 'ynab-app';
  return 'other';
}

export function letterUsage(
  devices: Pick<
    DeviceFile,
    'shortDeviceId' | 'deviceGUID' | 'friendlyName' | 'YNABVersion' | 'deviceType' | 'clientId'
  >[],
  myDeviceGUID: string | null,
): LetterUsage {
  const rows = devices
    .map((d) => ({
      letter: d.shortDeviceId,
      name: d.friendlyName ?? '',
      kind: kindOf(d),
      thisBrowser: d.deviceGUID === myDeviceGUID,
      usesLetter: isYnabLetter(d.shortDeviceId),
    }))
    .sort((a, b) => a.letter.localeCompare(b.letter));
  const used = rows.filter((r) => r.usesLetter).length;
  return {
    used,
    limit: LETTER_LIMIT,
    level: used >= LETTER_LIMIT ? 'full' : used >= WARN_FROM ? 'warn' : 'ok',
    devices: rows,
  };
}
