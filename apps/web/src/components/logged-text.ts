import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import type { LoggedEntry } from './entry-state';

/** What the Add food panel says right after a log. */
export const loggedText = (entry: LoggedEntry, unit: EnergyUnit): string =>
  `Logged ${formatEnergy(entry.kcal, unit)}: ${entry.name}.`;

/** What it says once the owner has taken that log back. */
export const removedText = (entry: LoggedEntry): string => `Removed ${entry.name}.`;
