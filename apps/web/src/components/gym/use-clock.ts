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

/** Whole minutes since a session began, worked out from its start, so a locked phone does not hold them back. */
export function useMinutesSince(startedAt: string): number | null {
  return useClock(() => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 60_000)));
}
