'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { EnergyUnit } from '@/domain/energy';
import { AddWorkoutForm } from './entry-forms';
import type { LoggedEntry } from './entry-state';
import { GymLink } from './gym/gym-link';
import { timedHref } from './timed/timed-address';
import { useToday } from './gym/use-clock';
import { scrollBehavior } from './scroll-behavior';
import { LoggedNote } from './logged-note';
import { FoodPanel, type RecipeOption } from './food-panel';
import { CloseIcon, PlusIcon } from './icons';
import { panel, primaryPair, secondaryButton, secondaryPair, sectionTitle } from './ui';

type Open = 'food' | 'workout' | null;

/**
 * The two quick actions under the balance. Each opens its form in place, right below,
 * with its first field ready to type into; tapping it again closes it. Eating out has its own page.
 */
export function QuickAdd({
  unit,
  defaultDay: renderedDay,
  recipes,
  room,
  isToday,
}: {
  unit: EnergyUnit;
  defaultDay: string;
  recipes: RecipeOption[];
  /** The room line Today shows, or null on a past day. */
  room: string | null;
  /** Eating out is for today only, and a gym session on a past day is logged and not started. */
  isToday: boolean;
}) {
  // Today may be a copy saved on an earlier day, and what is added now still belongs to today.
  const now = useToday(renderedDay);
  const defaultDay = isToday ? now : renderedDay;
  const [open, setOpenRaw] = useState<Open>(null);
  const [logged, setLogged] = useState<LoggedEntry | null>(null);
  const foodRef = useRef<HTMLDivElement>(null);
  const workoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = open === 'food' ? foodRef.current : open === 'workout' ? workoutRef.current : null;
    box?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    // Only the food sheet lines its top up under the page edge; Add workout keeps its older nearest scroll.
    box?.scrollIntoView({ block: open === 'food' ? 'start' : 'nearest', behavior: scrollBehavior() });
  }, [open]);

  // Closing the food panel forgets what it last logged; the next log replaces it.
  const setOpen = (next: Open) => {
    if (next !== 'food') setLogged(null);
    setOpenRaw(next);
  };

  const toggle = (which: Exclude<Open, null>) => setOpen(open === which ? null : which);

  const sheet = (which: Exclude<Open, null>, title: string, ref: React.RefObject<HTMLDivElement | null>, form: React.ReactNode, note?: React.ReactNode) => (
    <div className="reveal" data-open={open === which} inert={open !== which}>
      <div>
        <div ref={ref} id={`quick-${which}`} className={`${panel} mt-3 flex flex-col gap-4 p-5${which === 'food' ? ' scroll-mt-4' : ''}`}>
          <div className="flex items-center justify-between">
            <h2 className={sectionTitle}>{title}</h2>
            <button
              type="button"
              onClick={() => setOpen(null)}
              aria-label={`Close ${title.toLowerCase()}`}
              className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"
            >
              <CloseIcon size={20} />
            </button>
          </div>
          {note}
          {form}
        </div>
      </div>
    </div>
  );

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          aria-expanded={open === 'food'}
          aria-controls="quick-food"
          onClick={() => toggle('food')}
          className={primaryPair}
        >
          <PlusIcon size={18} />
          Add food
        </button>
        <button
          type="button"
          aria-expanded={open === 'workout'}
          aria-controls="quick-workout"
          onClick={() => toggle('workout')}
          className={secondaryPair}
        >
          <PlusIcon size={18} />
          Add workout
        </button>
      </div>
      {sheet(
        'food',
        'Add food',
        foodRef,
        <FoodPanel unit={unit} defaultDay={defaultDay} recipes={recipes} onLogged={setLogged} />,
        // Always mounted, so a screen reader announces what lands in it.
        <div role="status" className="empty:-mb-4">
          {logged && <LoggedNote key={logged.id} entry={logged} room={room} unit={unit} defaultDay={defaultDay} />}
        </div>,
      )}
      {sheet(
        'workout',
        'Add workout',
        workoutRef,
        <AddWorkoutForm defaultDay={defaultDay} />,
        <div className="flex flex-col gap-2">
          <GymLink day={isToday ? undefined : defaultDay} className={`${secondaryButton} w-full`}>
            {isToday ? 'Start a gym session' : 'Log a gym session'}
          </GymLink>
          <Link href={timedHref({ day: isToday ? undefined : defaultDay })} className={`${secondaryButton} w-full`}>
            Log a run or Hyrox
          </Link>
        </div>,
      )}
      {isToday && (
        <Link href="/eat-out" className={`${secondaryButton} mt-3 w-full`}>
          Eating out
        </Link>
      )}
    </div>
  );
}
