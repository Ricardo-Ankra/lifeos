import { formatEnergy, type EnergyUnit } from '@/domain/energy';

/** "60 min · about 380 kcal". A typed burn is not "about", and with no burn known only the minutes show. */
export function burnText(w: { minutes: number; kcal: number | null; isEstimate: boolean }, unit: EnergyUnit): string {
  if (w.kcal === null) return `${w.minutes} min`;
  return `${w.minutes} min · ${w.isEstimate ? 'about ' : ''}${formatEnergy(w.kcal, unit)}`;
}

/** A day's workouts that no plan is linked to, in one line. */
export function alsoDoneText(workouts: { name: string; minutes: number }[]): string | null {
  if (workouts.length === 0) return null;
  return `Also done: ${workouts.map((w) => `${w.name}, ${w.minutes} min`).join('; ')}`;
}
