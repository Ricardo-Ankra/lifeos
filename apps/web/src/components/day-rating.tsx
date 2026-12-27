'use client';

import { useState, useTransition } from 'react';
import { rateDayAction } from '@/app/(app)/today/rating-actions';
import type { Day } from '@/domain/dates';
import { DAY_RATINGS, RATING_LABELS, type DayRating } from '@/domain/day-rating';
import type { EnergyUnit } from '@/domain/energy';
import { attempt, TRY_AGAIN } from './attempt';
import { ratingHelp } from './forecast-strip-lines';
import { CheckIcon } from './icons';
import { errorText, noteText, panel, sectionTitle } from './ui';
import { useOnline } from './use-online';

/**
 * How a day gone by really went. The choice in force comes from the server, the automatic one
 * included, so tapping it again is still a choice: it makes an assumed Normal the owner's own.
 */
export function DayRatingPicker({
  day,
  rating,
  hasLog,
  unit,
}: {
  day: Day;
  rating: DayRating;
  /** Whether anything is logged or planned; with nothing there is no log to go by. */
  hasLog: boolean;
  unit: EnergyUnit;
}) {
  const online = useOnline();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const options = DAY_RATINGS.filter((r) => hasLog || r !== 'as_logged');

  const rate = (choice: DayRating) => {
    setError(null);
    start(async () => {
      const result = await attempt(() => rateDayAction({ day, rating: choice }), { error: TRY_AGAIN });
      if ('error' in result) setError(result.error);
    });
  };

  return (
    <div role="group" aria-labelledby="day-rating-title" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
      <h2 id="day-rating-title" className={sectionTitle}>
        How did this day really go?
      </h2>
      <div className={`grid gap-1 rounded-3xl bg-sunken p-1 ${options.length === 4 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {options.map((option) => {
          const chosen = option === rating;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={chosen}
              disabled={pending || !online}
              onClick={() => rate(option)}
              className={`flex min-h-11 items-center justify-center gap-1 rounded-full text-[0.9375rem] font-bold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-55 ${
                chosen ? 'bg-panel text-ink shadow-[0_1px_3px_rgba(11,27,43,0.12)]' : 'text-muted hover:text-ink'
              }`}
            >
              {chosen && <CheckIcon size={16} />}
              {RATING_LABELS[option]}
            </button>
          );
        })}
      </div>
      <p className={noteText}>{ratingHelp(unit)}</p>
      {!online && <p className={noteText}>Rating a day needs a connection.</p>}
      {error !== null && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </div>
  );
}
