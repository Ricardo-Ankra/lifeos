'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';
import { sendGymSessionAction } from '@/app/(app)/gym/actions';
import { createGymSender, retryWhileWaiting } from './gym-sender';
import { createGymStore, type GymState, type GymStore } from './gym-store';

// One store and one sender for the whole page, so every screen shows the same sessions.
let gymStore: GymStore | null = null;
let gymSender: ReturnType<typeof createGymSender> | null = null;
let refreshPage: (() => void) | null = null;

function theStore(): GymStore {
  // Reached for on each call: where storage is switched off, that throws, and the store handles it.
  gymStore ??= createGymStore({
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  });
  return gymStore;
}

function sendAll(): void {
  gymSender ??= createGymSender({
    store: theStore(),
    send: sendGymSessionAction,
    online: () => navigator.onLine,
    refresh: () => refreshPage?.(),
  });
  void gymSender.sendAll();
}

const subscribe = (fn: () => void) => theStore().subscribe(fn);
const snapshot = () => theStore().getState();
const serverSnapshot = () => null;

/** The gym sessions on this phone. `state` is null during the server render and hydration. */
export function useGym(): { state: GymState | null; store: GymStore; sendAll: () => void } {
  const state = useSyncExternalStore<GymState | null>(subscribe, snapshot, serverSnapshot);
  return { state, store: theStore(), sendAll };
}

/** Sends the finished sessions still on the phone, from whichever screen is open. */
export function GymSync() {
  const router = useRouter();
  useEffect(() => {
    refreshPage = () => router.refresh();
    const onStorage = () => theStore().reload();
    // A page brought back by the Back button was told of no changes while it was away.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      theStore().reload();
      sendAll();
    };
    window.addEventListener('online', sendAll);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    sendAll();
    const stopRetrying = retryWhileWaiting({
      store: theStore(),
      sendAll,
      visible: () => document.visibilityState === 'visible',
    });
    return () => {
      stopRetrying();
      window.removeEventListener('online', sendAll);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [router]);
  return null;
}
