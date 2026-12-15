'use client';

import { useEffect, useRef, useState } from 'react';
import type { EnergyUnit } from '@/domain/energy';
import { AddFoodForm, AddWorkoutForm } from './entry-forms';
import { CloseIcon, PlusIcon } from './icons';
import { panel, primaryPair, secondaryPair, sectionTitle } from './ui';

type Open = 'food' | 'workout' | null;

/**
 * The two quick actions under the balance. Each opens its form in place, right below,
 * with the name field ready to type into; tapping it again closes it.
 */
export function QuickAdd({ unit, defaultDay }: { unit: EnergyUnit; defaultDay: string }) {
  const [open, setOpen] = useState<Open>(null);
  const foodRef = useRef<HTMLDivElement>(null);
  const workoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = open === 'food' ? foodRef.current : open === 'workout' ? workoutRef.current : null;
    box?.querySelector<HTMLInputElement>('input[name="name"]')?.focus({ preventScroll: true });
    box?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open]);

  const toggle = (which: Exclude<Open, null>) => setOpen((current) => (current === which ? null : which));

  const sheet = (which: Exclude<Open, null>, title: string, ref: React.RefObject<HTMLDivElement | null>, form: React.ReactNode) => (
    <div className="reveal" data-open={open === which} inert={open !== which}>
      <div>
        <div ref={ref} id={`quick-${which}`} className={`${panel} mt-3 flex flex-col gap-4 p-5`}>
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
      {sheet('food', 'Add food', foodRef, <AddFoodForm unit={unit} defaultDay={defaultDay} />)}
      {sheet('workout', 'Add workout', workoutRef, <AddWorkoutForm defaultDay={defaultDay} />)}
    </div>
  );
}
