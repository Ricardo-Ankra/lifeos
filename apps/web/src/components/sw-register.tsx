'use client';

import { useEffect } from 'react';

/** Registers the service worker in production builds only, so `next dev` never caches. */
export function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.error('Service worker registration failed', err);
    });
  }, []);
  return null;
}
