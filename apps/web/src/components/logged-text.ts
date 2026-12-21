import { formatShortDay, formatShortWeekday } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import type { LoggedEntry } from './entry-state';

/**
 * What the Add food panel says right after a log. A log to a day other than the panel's own
 * says which day, since the panel's balance is not the one it landed on.
 */
export const loggedText = (entry: LoggedEntry, unit: EnergyUnit, defaultDay: string): string => {
  const energy = formatEnergy(entry.kcal, unit);
  if (entry.day === defaultDay) return `Logged ${energy}: ${entry.name}.`;
  return `Logged ${energy} on ${formatShortWeekday(entry.day)} ${formatShortDay(entry.day)}: ${entry.name}.`;
};

/** What it says once the owner has taken that log back. */
export const removedText = (entry: LoggedEntry): string => `Removed ${entry.name}.`;
