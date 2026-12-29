'use client';

import { useSyncExternalStore } from 'react';
import { logDayFor, type Day } from '@/domain/dates';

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

/** The later of the day a page was drawn on and the day by the phone's clock, which the server render does not have. */
export function laterDay(drawn: Day, now: Day | null): Day {
  return now !== null && now > drawn ? now : drawn;
}

/** The day it is, for a page drawn on `drawn`. That may be a copy saved on an earlier day. */
export function useToday(drawn: Day): Day {
  return laterDay(drawn, useClock(() => logDayFor(new Date())));
}

/** Whole minutes since a session began, worked out from its start, so a locked phone does not hold them back. */
export function useMinutesSince(startedAt: string): number | null {
  return useClock(() => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 60_000)));
}
