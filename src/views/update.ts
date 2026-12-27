// Whether a new build of the app is installed and waiting to take over. It waits until every page of the old build is
// closed, or until the person taps Reopen; both the phone and the desktop say so, quietly. Taking over is always the
// person's tap, never automatic, so nothing being typed is lost.
import { useSyncExternalStore } from 'react';

/** The one sentence both views show when an update waits, with the phone and desktop keeping the same words. */
export const UPDATE_READY_WORDS = 'Update ready. Reopen the app to finish.';
/** The notice's action, which reloads the page to hand over to the waiting build. */
export const UPDATE_REOPEN_LABEL = 'Reopen';

/** How long Reopen waits for the new build to take over before it reloads anyway. */
const TAKE_OVER_MS = 3000;

/**
 * Takes over the waiting build: called only from the person's tap (the notice's Reopen action). A reload alone keeps the
 * old worker, since this page never closes, so the waiting one is told to take over first (service-worker/worker.js).
 */
export async function reopenApp(): Promise<void> {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const worker = reg?.waiting;
  if (worker) {
    await new Promise<void>((resolve) => {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated' || worker.state === 'redundant') resolve();
      });
      setTimeout(resolve, TAKE_OVER_MS);
      worker.postMessage('take-over');
    });
  }
  window.location.reload();
}

type Listener = () => void;

let ready = false;
let started = false;
const listeners = new Set<Listener>();

/** Once true it stays so until the page reloads: a build another tab let in still needs this page to reload. */
function setReady() {
  if (ready) return;
  ready = true;
  for (const listener of listeners) listener();
}

/** Reads the registration once, then turns `ready` on from the moment a new worker is waiting. */
async function watch() {
  if (started) return;
  started = true;
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    // The first install passes through "waiting" too, with no build active before it: not an update.
    const check = () => {
      if (reg.waiting && reg.active) setReady();
    };
    const follow = () => reg.installing?.addEventListener('statechange', check);
    check();
    // A new build may already be installing by now, its updatefound gone by.
    follow();
    reg.addEventListener('updatefound', follow);
  } catch {
    // No worker here (dev, or an unsupported browser): no update line.
  }
}

const subscribe = (listener: Listener) => {
  listeners.add(listener);
  void watch();
  return () => listeners.delete(listener);
};

const getSnapshot = () => ready;

/** True once a new build is installed and waiting for the current pages to close. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
