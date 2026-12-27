// What the screens need of a page that happy-dom (or Node) does not give them. Import it first in a test that mounts a
// screen: the app reads its storage when its modules load.

import { FakeLocks } from './fake-locks';

// Node 26 has a localStorage global of its own that refuses to work without a file; the app only needs the web API.
const data = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  },
});

// Browsers mark a cancelled animation's `finished` promise as handled (Web Animations, "cancel an animation");
// happy-dom leaves it unhandled, which the sheets do whenever they close mid-slide.
if (typeof Element !== 'undefined') {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<typeof animate>) {
    const a = animate.apply(this, args);
    a.finished.catch(() => {});
    return a;
  };
}

// The person asks for reduced motion: the app's springs then last 1 ms (src/ui/kit/motion.ts) instead of 500, which every
// page pushed or sheet closed in a test would otherwise wait out. The real springs are judged in WebKit (test/e2e).
if (typeof globalThis.matchMedia === 'function') {
  const matchMedia = globalThis.matchMedia.bind(globalThis);
  globalThis.matchMedia = (query: string) => {
    const list = matchMedia(query);
    return /prefers-reduced-motion:\s*reduce/.test(query) ? Object.create(list, { matches: { value: true } }) : list;
  };
}

// The Web Locks every sync takes; happy-dom has none, and without them the app will not sync.
if (typeof navigator !== 'undefined' && !navigator.locks)
  Object.defineProperty(navigator, 'locks', { configurable: true, value: new FakeLocks().tab() });
