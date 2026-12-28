import { useSyncExternalStore } from 'react';

/**
 * On weak or no signal the service worker opens Today from its saved copy. This keeps what the worker
 * said of the page that was loaded, for as long as that page is open: Back brings the old figures up
 * again without another word from the worker.
 */
type SavedCopy = {
  /** When the copy was rendered. Whatever is refreshed into the page later was rendered at another time. */
  renderedAt: string | null;
  /** Whether a newer page has come and been saved since. */
  newer: boolean;
};

let copy: SavedCopy = { renderedAt: null, newer: false };
let asked = false;
let touched = false;
const listeners = new Set<() => void>();

function set(next: SavedCopy) {
  copy = next;
  for (const fn of [...listeners]) fn();
}

/** Asks the worker, once for each page load, whether this page came from its saved copy. */
export function askAboutCopy(renderedAt: string): void {
  if (asked) return;
  asked = true;
  const touch = () => {
    touched = true;
  };
  document.addEventListener('click', touch, { capture: true, once: true });
  document.addEventListener('input', touch, { capture: true, once: true });
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }) => {
    if (data === 'copy') set({ renderedAt, newer: false });
    if (data === 'newer') set({ renderedAt, newer: true });
  };
  navigator.serviceWorker?.controller?.postMessage('from-saved-copy?', [port2]);
}

const NONE: SavedCopy = { renderedAt: null, newer: false };

export function useSavedCopy(): SavedCopy {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => copy,
    () => NONE,
  );
}

/**
 * Whether a page may refresh without being asked to. A refresh that fails, or that finds LifeOS was
 * updated since, loads the whole page again. That is likely from a saved copy, and takes what is being
 * typed with it, so a copy that has been tapped or typed on is left alone.
 */
export function mayRefresh(renderedAt: string): boolean {
  return copy.renderedAt !== renderedAt || !touched;
}
