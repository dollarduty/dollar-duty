// An in-memory journal for unit tests of the budget's modules that keep their state in it.
import type { KeyValue } from '../../src/engine/kv';

export class MemoryJournal implements KeyValue {
  readonly data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}
