import type { ReactNode } from 'react';
import type { Day } from '@/domain/dates';

// Both are plain links, not next/link: the service worker only saves and serves whole page loads,
// so these are the ones that work without a connection.

type LinkProps = { label?: string; className?: string; children: ReactNode };

/**
 * To the session screen: the session in progress or a new one. With `day`, one for a day gone by.
 * With `fix`, the refused session of that id.
 */
export function GymLink({ day, fix, label, className, children }: LinkProps & { day?: Day; fix?: string }) {
  const query = fix ? `?fix=${fix}` : day ? `?day=${day}` : '';
  return (
    <a href={`/gym${query}`} aria-label={label} className={className}>
      {children}
    </a>
  );
}

/** To Today, or with `day` to a day gone by. */
export function TodayLink({ day, label, className, children }: LinkProps & { day?: Day }) {
  return (
    <a href={day ? `/today?day=${day}` : '/today'} aria-label={label} className={className}>
      {children}
    </a>
  );
}
