import { activityOf, estimateWorkoutKcal } from '@/domain/activities';
import { typedNumber } from '@/domain/typed-number';
import {
  ENTER_KCAL_MESSAGE,
  KCAL_MESSAGE,
  MAX_KCAL,
  MAX_MINUTES,
  MIN_MINUTES,
  MINUTES_MESSAGE,
  NO_WEIGHT_MESSAGE,
  TOO_LONG_MESSAGE,
  WHOLE_MINUTES_MESSAGE,
} from '@/domain/workout-limits';

// The phone's check of a planned workout's typed figures, by the server's rules and words, so that nothing which
// waits without a connection is refused when it is sent.

function minutesProblem(minutes: number): string | null {
  if (!(minutes >= MIN_MINUTES && minutes <= MAX_MINUTES)) return MINUTES_MESSAGE;
  return Number.isInteger(minutes) ? null : WHOLE_MINUTES_MESSAGE;
}

/** The estimate to show as the minutes are typed; null when there is none that would be saved. */
export function estimateFor(activity: string | null, weightKg: number | null, minutes: string): number | null {
  const known = activityOf(activity);
  const typed = typedNumber(minutes);
  if (!known || weightKg === null || minutesProblem(typed)) return null;
  const kcal = estimateWorkoutKcal({ activity: known.key, weightKg, minutes: typed });
  return kcal > MAX_KCAL ? null : kcal;
}

/** The figures to send, or a message under each field that is wrong. A blank `kcal` asks for the estimate. */
export function readFigures(
  typed: { minutes: string; kcal: string },
  about: { activity: string | null; weightKg: number | null },
): { figures: { minutes: number; kcal?: number } } | { errors: { minutes?: string; kcal?: string } } {
  const errors: { minutes?: string; kcal?: string } = {};
  const minutes = typedNumber(typed.minutes);
  const wrongMinutes = minutesProblem(minutes);
  if (wrongMinutes) errors.minutes = wrongMinutes;

  const blank = typed.kcal.trim() === '';
  const kcal = blank ? undefined : typedNumber(typed.kcal);
  const activity = activityOf(about.activity);
  if (kcal !== undefined) {
    if (!(kcal >= 0 && kcal <= MAX_KCAL)) errors.kcal = KCAL_MESSAGE;
  } else if (!activity) {
    errors.kcal = ENTER_KCAL_MESSAGE;
  } else if (!wrongMinutes) {
    // As on the server, an estimate is only tried once the minutes are right.
    if (about.weightKg === null) errors.kcal = NO_WEIGHT_MESSAGE;
    else if (estimateFor(activity.key, about.weightKg, typed.minutes) === null) errors.minutes = TOO_LONG_MESSAGE;
  }

  if (errors.minutes || errors.kcal) return { errors };
  return { figures: kcal === undefined ? { minutes } : { minutes, kcal } };
}
