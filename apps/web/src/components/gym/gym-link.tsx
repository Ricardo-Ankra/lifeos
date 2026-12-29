import type { ReactNode } from 'react';
import type { Day } from '@/domain/dates';
import { gymHref, type PlanAsked } from './gym-address';

// Both are plain links, not next/link: the service worker only saves and serves whole page loads,
// so these are the ones that work without a connection.

type LinkProps = { label?: string; className?: string; children: ReactNode };

/** To the session screen, as `gymHref` has it. */
export function GymLink({
  day,
  fix,
  plan,
  label,
  className,
  children,
}: LinkProps & { day?: Day; fix?: string; plan?: PlanAsked }) {
  return (
    <a href={gymHref({ day, fix, plan })} aria-label={label} className={className}>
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
