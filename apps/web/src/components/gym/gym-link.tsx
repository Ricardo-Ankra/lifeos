import type { ReactNode } from 'react';
import type { Day } from '@/domain/dates';

// Both are plain links, not next/link: the service worker only saves and serves whole page loads,
// so these are the ones that work without a connection.

/** To the session screen: the session in progress or a new one, or a new one for a day gone by. */
export function GymLink({ day, className, children }: { day?: Day; className?: string; children: ReactNode }) {
  return (
    <a href={day ? `/gym?day=${day}` : '/gym'} className={className}>
      {children}
    </a>
  );
}

export function TodayLink({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <a href="/today" aria-label={label} className={className}>
      {children}
    </a>
  );
}
