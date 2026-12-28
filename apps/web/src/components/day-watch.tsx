'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { logDayHasChanged } from '@/domain/dates';
import { mayRefresh } from './saved-copy';

/**
 * Refreshes the page when the log day has moved on since it was rendered (a phone left
 * open overnight), so forms and totals never keep working on yesterday. A page that may be a saved
 * copy gives when it was rendered, and is left alone while it is in use.
 */
export function DayWatch({ renderedDay, renderedAt }: { renderedDay: string; renderedAt?: string }) {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      if (renderedAt !== undefined && !mayRefresh(renderedAt)) return;
      if (document.visibilityState === 'visible' && logDayHasChanged(renderedDay, new Date())) {
        router.refresh();
      }
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [renderedDay, renderedAt, router]);
  return null;
}
