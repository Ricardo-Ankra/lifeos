'use client';

import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, 1000);
  // Timers stop while the phone is locked, so the clock is read again as soon as the screen is back.
  document.addEventListener('visibilitychange', onChange);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onChange);
  };
}

/** What `read` makes of the phone's clock, kept up to date. Null during the server render and hydration. */
export function useClock<T extends string | number>(read: () => T): T | null {
  return useSyncExternalStore<T | null>(subscribe, read, () => null);
}
