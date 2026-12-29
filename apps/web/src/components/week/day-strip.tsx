'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { formatLongDay, formatShortWeekday, type Day } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { RunIcon } from '../icons';

export type StripDay = { day: Day; kcal: number | null; workout: boolean };

/**
 * The week's seven days, each with the owner's planned and logged energy; one is open below.
 * Each day is a real link, so it works before the page's script loads and as a deep link;
 * with `onPick`, a plain tap picks the day here instead of loading a page.
 */
export function DayStrip({
  weekStart,
  days,
  selected,
  unit,
  onPick,
}: {
  weekStart: Day;
  days: StripDay[];
  selected: Day;
  unit: EnergyUnit;
  onPick?: (day: Day) => void;
}) {
  return (
    <nav aria-label="Days">
      <ol className="grid grid-cols-7 gap-px">
        {days.map(({ day, kcal, workout }) => {
          const current = day === selected;
          const energy = kcal === null ? null : formatEnergy(kcal, unit);
          return (
            <li key={day}>
              <Link
                href={`/week?start=${weekStart}&day=${day}`}
                prefetch={false}
                onClick={(event) => {
                  // Let a new tab or window open as the browser would.
                  if (!onPick || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                    return;
                  }
                  event.preventDefault();
                  onPick(day);
                }}
                aria-current={current ? 'date' : undefined}
                aria-label={`${formatLongDay(day)}, ${energy ?? 'nothing planned'}${workout ? ', workout' : ''}`}
                scroll={false}
                className={`relative flex h-[4.5rem] flex-col items-center justify-center gap-0.5 rounded-2xl pt-2 ${
                  current ? 'bg-ink text-white' : 'text-ink hover:bg-sunken'
                }`}
              >
                {/* A workout planned or done that day; the label says it for a screen reader. */}
                {workout && <RunIcon size={11} className="absolute top-[3px] right-2" />}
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

// Fired after a pick rewrites the address, so the shown day follows it.
const PICKED = 'lifeos:day-picked';

function onPicked(change: () => void) {
  window.addEventListener(PICKED, change);
  return () => window.removeEventListener(PICKED, change);
}

/**
 * The day strip and the seven days' plans, all in the page, with one shown. Picking a day
 * switches here and records it in the address, so every day of a saved week reads offline.
 * The address decides the day: a page saved for offline use may have been saved showing
 * another day than the address now asks for. `panels` holds one day each, in the order of `days`.
 */
export function WeekDays({
  weekStart,
  days,
  initial,
  unit,
  panels,
}: {
  weekStart: Day;
  days: StripDay[];
  initial: Day;
  unit: EnergyUnit;
  panels: React.ReactNode[];
}) {
  const inAddress = useSyncExternalStore(
    onPicked,
    () => {
      const asked = new URL(window.location.href).searchParams.get('day');
      return days.some((d) => d.day === asked) ? asked : null;
    },
    () => null,
  );
  const selected = inAddress ?? initial;

  const pick = (day: Day) => {
    const url = new URL(window.location.href);
    url.searchParams.set('day', day);
    window.history.replaceState(null, '', url);
    window.dispatchEvent(new Event(PICKED));
  };

  return (
    <>
      <DayStrip weekStart={weekStart} days={days} selected={selected} unit={unit} onPick={pick} />
      {days.map(({ day }, i) => (
        <div key={day} hidden={day !== selected} className="contents">
          {panels[i]}
        </div>
      ))}
    </>
  );
}
