import Link from 'next/link';
import { formatLongDay, formatShortWeekday, type Day } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';

export type StripDay = { day: Day; kcal: number | null };

/** The week's seven days, each with the owner's planned and logged energy; one is open below. */
export function DayStrip({
  weekStart,
  days,
  selected,
  unit,
}: {
  weekStart: Day;
  days: StripDay[];
  selected: Day;
  unit: EnergyUnit;
}) {
  return (
    <nav aria-label="Days">
      <ol className="grid grid-cols-7 gap-1">
        {days.map(({ day, kcal }) => {
          const current = day === selected;
          const energy = kcal === null ? null : formatEnergy(kcal, unit);
          return (
            <li key={day}>
              <Link
                href={`/week?start=${weekStart}&day=${day}`}
                aria-current={current ? 'date' : undefined}
                aria-label={`${formatLongDay(day)}, ${energy ?? 'nothing planned'}`}
                scroll={false}
                className={`flex h-[4.5rem] flex-col items-center justify-center gap-0.5 rounded-2xl ${
                  current ? 'bg-ink text-white' : 'text-ink hover:bg-sunken'
                }`}
              >
                <span className={`text-xs font-semibold ${current ? 'text-on-ink-muted' : 'text-muted'}`}>
                  {formatShortWeekday(day)}
                </span>
                <span className="text-base leading-5 font-bold">{Number(day.slice(8))}</span>
                {energy ? (
                  <span className="text-[0.6875rem] leading-4 font-bold tracking-[-0.03em]">
                    {energy.replace(/ (kcal|kJ)$/, '')}
                  </span>
                ) : (
                  <span aria-hidden="true" className={`my-[5px] size-1.5 rounded-full ${current ? 'bg-on-ink-muted' : 'bg-line'}`} />
                )}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
