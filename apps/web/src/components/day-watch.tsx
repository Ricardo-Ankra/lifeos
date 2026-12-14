'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { logDayHasChanged } from '@/domain/dates';

/**
 * Refreshes the page when the log day has moved on since it was rendered (a phone left
 * open overnight), so forms and totals never keep working on yesterday.
 */
export function DayWatch({ renderedDay }: { renderedDay: string }) {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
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
  }, [renderedDay, router]);
  return null;
}
