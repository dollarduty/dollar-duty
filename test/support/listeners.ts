// Watches every event listener added to and removed from the page's nodes, window and document, so a test can say
// which are still there. Call `watchListeners()` in beforeEach and `.stop()` in afterEach.

/** One page's listeners, as far as the test can tell. */
export interface ListenerWatch {
  /** Listeners added since the watch began, and listeners removed. */
  adds(): number;
  removes(): number;
  /** The listeners that can still be called: on the window, the document, or a node still on the page. Those on nodes the page has dropped are gone with them. */
  live(): string[];
  /** The live ones on this node alone. */
  on(target: EventTarget): string[];
  stop(): void;
}

// happy-dom's nodes, window and document each get addEventListener from the class that defines it; find that one.
const owner = (o: object): EventTarget => {
  // biome-ignore lint/suspicious/noExplicitAny: walks prototypes of unrelated happy-dom classes
  let p: any = o;
  while (p && !Object.hasOwn(p, 'addEventListener')) p = Object.getPrototypeOf(p);
  return p;
};

let counter = 0;
const id = (o: unknown) => {
  const w = o as { __id?: number };
  w.__id ??= ++counter;
  return w.__id;
};
const key = (target: unknown, type: string, listener: unknown, options: unknown) => {
  const capture =
    typeof options === 'boolean' ? options : Boolean((options as AddEventListenerOptions | undefined)?.capture);
  return `${id(target)}:${type}:${id(listener)}:${capture}`;
};

export function watchListeners(): ListenerWatch {
  const open = new Map<string, EventTarget>();
  let adds = 0;
  let removes = 0;
  const protos = [...new Set([owner(document.createElement('div')), owner(document), owner(window)])] as EventTarget[];
  const real = protos.map((p) => ({ p, add: p.addEventListener, remove: p.removeEventListener }));
  for (const { p, add, remove } of real) {
    p.addEventListener = function (this: EventTarget, type: string, listener: unknown, options?: unknown) {
      const k = key(this, type, listener, options);
      if (!open.has(k)) {
        open.set(k, this);
        adds++;
      }
      return add.call(this, type, listener as EventListener, options as AddEventListenerOptions);
    } as typeof p.addEventListener;
    p.removeEventListener = function (this: EventTarget, type: string, listener: unknown, options?: unknown) {
      if (open.delete(key(this, type, listener, options))) removes++;
      return remove.call(this, type, listener as EventListener, options as AddEventListenerOptions);
    } as typeof p.removeEventListener;
  }
  const isLive = (t: EventTarget) => t === window || t === document || (t as Node).isConnected;
  return {
    adds: () => adds,
    removes: () => removes,
    live: () => [...open].filter(([, t]) => isLive(t)).map(([k]) => k),
    on: (target) => [...open].filter(([, t]) => t === target).map(([k]) => k),
    stop() {
      for (const { p, add, remove } of real) {
        p.addEventListener = add;
        p.removeEventListener = remove;
      }
    },
  };
}
