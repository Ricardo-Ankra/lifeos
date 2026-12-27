import { formatLongDay, type Day } from '@/domain/dates';
import { BackIcon } from '../icons';
import { pageTitle } from '../ui';
import { TodayLink } from './gym-link';

/** The top of a session screen. `backTo` is a day gone by for Back to open in place of today. */
export function GymHeader({ title, day = null, backTo }: { title: string; day?: Day | null; backTo?: Day }) {
  return (
    <header className="flex items-center gap-2">
      <TodayLink
        day={backTo}
        label={backTo ? `Back to ${formatLongDay(backTo)}` : 'Back to Today'}
        className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken"
      >
        <BackIcon size={22} />
      </TodayLink>
      <div className="min-w-0">
        <h1 tabIndex={-1} className={`${pageTitle} outline-none`}>
          {title}
        </h1>
        {day !== null && <p className="text-sm font-semibold text-muted">{formatLongDay(day)}</p>}
      </div>
    </header>
  );
}
