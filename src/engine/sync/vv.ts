// Stamps and knowledge: who has seen which change.

/** Knowledge: for each device, the highest change number seen from it. */
export type VV = ReadonlyMap<string, number>;
/** One change of one device. */
export type Stamp = { device: string; counter: number };

/** By character code, never by locale: every device must sort ids alike. */
export function compareDeviceIds(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

export function parseStamp(text: string): Stamp {
  const parts = text.split('-');
  if (parts.length !== 2) throw new Error(`Not a version stamp: "${text}"`);
  // `| 0` holds the number in 32 bits, and makes 0 of a missing one.
  return { device: parts[0].trim(), counter: parseInt(parts[1], 10) | 0 };
}

export function formatStamp(s: Stamp): string {
  return `${s.device}-${s.counter}`;
}

/** Null means "none given", which is not the same as knowing nothing. */
export function parseVV(text: string | null | undefined): Map<string, number> | null {
  if (!text) return null;
  const vv = new Map<string, number>();
  for (const part of text.split(',')) {
    const { device, counter } = parseStamp(part);
    const seen = vv.get(device);
    if (seen === undefined || counter > seen) vv.set(device, counter);
  }
  return vv;
}

const sortedEntries = (vv: VV): [string, number][] => [...vv].sort(([a], [b]) => compareDeviceIds(a, b));

export function formatVV(vv: VV): string {
  return sortedEntries(vv)
    .map(([device, counter]) => formatStamp({ device, counter }))
    .join(',');
}

export function get(vv: VV, device: string): number {
  return vv.get(device) ?? 0;
}

/** Whether `a` covers `b`: at least as high for every device in either; `strictly` also needs one higher. */
export function dominates(a: VV, b: VV, strictly = false): boolean {
  let higher = false;
  for (const vv of [a, b]) {
    for (const device of vv.keys()) {
      const difference = get(a, device) - get(b, device);
      if (difference < 0) return false;
      if (difference > 0) higher = true;
    }
  }
  return higher || !strictly;
}

export function dominatesStamp(vv: VV, s: Stamp): boolean {
  return get(vv, s.device) >= s.counter;
}

function combine(a: VV, b: VV, pick: (x: number, y: number) => number): Map<string, number> {
  const result = new Map<string, number>();
  for (const device of a.keys()) result.set(device, pick(get(a, device), get(b, device)));
  for (const device of b.keys()) result.set(device, pick(get(a, device), get(b, device)));
  return result;
}

export function join(a: VV, b: VV): Map<string, number> {
  return combine(a, b, Math.max);
}

export function meet(a: VV, b: VV): Map<string, number> {
  return combine(a, b, Math.min);
}

/**
 * Which of two versions is newer: -1 for `b`, 1 for `a`, 0 when neither writer had seen the other's.
 * `a` is the one already held and `b` the one arriving: when each covers the other, the arriving one counts as newer.
 */
export function compareVersions(aVersion: Stamp, aKnowledge: VV, bVersion: Stamp, bKnowledge: VV): -1 | 0 | 1 {
  if (dominatesStamp(bKnowledge, aVersion)) return -1;
  if (dominatesStamp(aKnowledge, bVersion)) return 1;
  return 0;
}

/** Listing order of files. Not a measure of which is newer, except that more of the same devices sorts later. */
export function compareForSort(a: VV, b: VV): number {
  const as = sortedEntries(a).filter(([, counter]) => counter !== 0);
  const bs = sortedEntries(b).filter(([, counter]) => counter !== 0);
  for (let i = 0; i < Math.min(as.length, bs.length); i++) {
    const [aDevice, aCounter] = as[i];
    const [bDevice, bCounter] = bs[i];
    // The smaller id comes later, hence the swapped arguments.
    if (aDevice !== bDevice) return compareDeviceIds(bDevice, aDevice);
    if (aCounter !== bCounter) return aCounter < bCounter ? -1 : 1;
  }
  return Math.sign(as.length - bs.length);
}

export function equalVV(a: VV, b: VV): boolean {
  return dominates(a, b) && dominates(b, a);
}

/** Knowledge that can't be changed once made. */
export class Knowledge {
  readonly counters: VV;

  private constructor(counters: VV) {
    this.counters = counters;
  }

  static parse(text: string | null | undefined): Knowledge | null {
    const counters = parseVV(text);
    return counters && new Knowledge(counters);
  }

  static of(counters: VV): Knowledge {
    return new Knowledge(new Map(counters));
  }

  get(device: string): number {
    return get(this.counters, device);
  }

  covers(other: Knowledge, strictly = false): boolean {
    return dominates(this.counters, other.counters, strictly);
  }

  equals(other: Knowledge): boolean {
    return equalVV(this.counters, other.counters);
  }

  toString(): string {
    return formatVV(this.counters);
  }
}
