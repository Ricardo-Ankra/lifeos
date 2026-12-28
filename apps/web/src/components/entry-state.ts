import { logDayFor, type Day } from '@/domain/dates';
import { kcalToKj, type EnergyUnit } from '@/domain/energy';

/** What a food log just stored, so the panel can say so and offer an undo. */
export type LoggedEntry = { id: string; day: string; name: string; kcal: number };

/** Shown when Undo fails, here and from the server action. */
export const UNDO_FAILED = "Couldn't undo that right now. Try again, or delete it from the entries below.";

export type EntryState = {
  errors: Record<string, string>;
  /** What the owner typed when the save failed, so the form is not wiped. */
  values: Record<string, string> | null;
  /** Counts successful saves; a change tells the form to reset itself. */
  saved: number;
  /** Set by the food loggers on success. */
  logged?: LoggedEntry;
};

export const initialEntryState: EntryState = { errors: {}, values: null, saved: 0 };

/**
 * The message for the line above a form: its form error, or else the first error that no
 * field shows under itself (`shownByField`).
 */
export function formAlert(errors: Record<string, string>, shownByField: string[]): string | undefined {
  return errors.form ?? Object.entries(errors).find(([field]) => !shownByField.includes(field))?.[1];
}

export type CarryState = { message: string | null; error: string | null };

/** The value as the owner typed it; converted only if the unit has been changed since. */
export function typedValue(
  entry: { kcal: number; enteredUnit: EnergyUnit; enteredValue: number },
  unit: EnergyUnit,
): string {
  if (entry.enteredUnit === unit) return String(entry.enteredValue);
  return String(Math.round(unit === 'kj' ? kcalToKj(entry.kcal) : entry.kcal));
}

/**
 * The time to show for a workout: when it was logged, or for a gym session (which has a `startedAt`)
 * when it began, since it may be sent days later. Null when it began on another day than it is on:
 * a session logged for an earlier day does not say when on that day it was.
 */
export function workoutTime({ day, createdAt, startedAt }: { day: Day; createdAt: Date; startedAt: Date | null }): Date | null {
  if (startedAt === null) return createdAt;
  return logDayFor(startedAt) === day ? startedAt : null;
}
