import { localDay, localMinutes, logDayFor } from './dates';
import { SLOT_TIMES, type Slot } from './forecast';

export type PlanStatus = 'planned' | 'skipped' | 'confirmed';

export const SLOTS: readonly Slot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export const SLOT_NAMES: Record<Slot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
};

/** "breakfast", "breakfast and lunch", "breakfast, lunch and dinner". */
export function joinSlots(slots: Slot[]): string {
  const names = slots.map((s) => SLOT_NAMES[s].toLowerCase());
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Which planned slots the forecast has counted by `now`, and how many planned kcal are still to come.
 * A slot counts once its time has passed; every slot counts once the calendar day is past the log day.
 */
export function todayPlanNotes(
  items: { slot: Slot; kcal: number; status: PlanStatus }[],
  now: Date,
): { countedSlots: Slot[]; laterKcal: number } {
  const dayIsOver = localDay(now) !== logDayFor(now);
  const minutes = localMinutes(now);
  const passed = (slot: Slot): boolean => {
    if (dayIsOver) return true;
    const at = SLOT_TIMES[slot];
    return at !== null && minutes >= at;
  };
  const planned = items.filter((i) => i.status === 'planned');
  const counted = new Set(planned.filter((i) => passed(i.slot)).map((i) => i.slot));
  return {
    countedSlots: SLOTS.filter((s) => counted.has(s)),
    laterKcal: planned.filter((i) => !passed(i.slot)).reduce((sum, i) => sum + i.kcal, 0),
  };
}
