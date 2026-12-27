// The Web Locks API for tests: exclusive locks granted in request order, shared by every tab of one
// origin, released when the callback settles or when the tab holding them is closed. Only what
// Dollar Duty uses (exclusive mode, ifAvailable).

export interface LocksLike {
  request<T>(name: string, callback: (lock: { name: string } | null) => Promise<T>): Promise<T>;
  request<T>(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: { name: string } | null) => Promise<T>,
  ): Promise<T>;
}

interface Waiter {
  tab: number;
  grant: () => void;
}

export class FakeLocks {
  private readonly holders = new Map<string, number>();
  private readonly queues = new Map<string, Waiter[]>();
  private nextTab = 1;

  /** Who holds each lock now, by tab number. */
  held(name: string): number | undefined {
    return this.holders.get(name);
  }

  /** One tab's `navigator.locks`. `close()` is the tab going away: its locks are freed and its waits dropped. */
  tab(): LocksLike & { close(): void } {
    const tab = this.nextTab++;
    let closed = false;
    const request = <T>(name: string, a: unknown, b?: unknown): Promise<T> => {
      const options = (typeof a === 'function' ? {} : a) as { ifAvailable?: boolean };
      const callback = (typeof a === 'function' ? a : b) as (lock: { name: string } | null) => Promise<T>;
      if (closed) return new Promise<T>(() => {});
      const queue = this.queues.get(name) ?? [];
      this.queues.set(name, queue);
      if (options.ifAvailable && (this.holders.has(name) || queue.length))
        return Promise.resolve().then(() => callback(null));
      return new Promise<T>((resolve, reject) => {
        const grant = () => {
          this.holders.set(name, tab);
          Promise.resolve()
            .then(() => callback({ name }))
            .then(resolve, reject)
            .finally(() => {
              // A closed tab's lock was already handed on.
              if (this.holders.get(name) === tab) this.release(name);
            });
        };
        queue.push({ tab, grant });
        this.pump(name);
      });
    };
    return {
      request: request as LocksLike['request'],
      close: () => {
        closed = true;
        for (const [name, queue] of this.queues)
          this.queues.set(
            name,
            queue.filter((w) => w.tab !== tab),
          );
        for (const [name, holder] of [...this.holders]) if (holder === tab) this.release(name);
      },
    };
  }

  private release(name: string) {
    this.holders.delete(name);
    this.pump(name);
  }

  private pump(name: string) {
    if (this.holders.has(name)) return;
    const next = this.queues.get(name)?.shift();
    if (next) next.grant();
  }
}
