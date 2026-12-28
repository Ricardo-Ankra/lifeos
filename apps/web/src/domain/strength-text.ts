import { formatShortDay, type Day } from './dates';
import type { Best, BestKind, ExerciseKind, SetFigures } from './strength';

export const NEW_BEST_NAMES: Record<BestKind, string> = {
  tested: '1 rep max',
  estimated: 'estimated 1 rep max',
  heaviest: 'heaviest set',
  reps: 'most reps',
  added: 'heaviest added weight',
};

/** "21 Dec", with the year once it is not this one: an earlier best can be years old. */
export function bestDayText(day: Day, today: Day): string {
  const year = day.slice(0, 4);
  return year === today.slice(0, 4) ? formatShortDay(day) : `${formatShortDay(day)} ${year}`;
}

const repsText = (reps: number) => `${reps} ${reps === 1 ? 'rep' : 'reps'}`;

/** "80 kg x 5, 5, 4": the weight is written only where it changes. */
export function setsText(kind: ExerciseKind, sets: SetFigures[]): string {
  let previous: number | null = null;
  return sets
    .map(({ weightKg, reps }) => {
      const weight = weightKg ?? 0;
      const same = weight === previous;
      const first = previous === null;
      previous = weight;
      if (same) return String(reps);
      if (kind === 'weighted') return `${weight} kg x ${reps}`;
      if (weight > 0) return `+${weight} kg x ${reps}`;
      // After an added weight, a bare count would read as done with it too.
      return first ? String(reps) : `bodyweight x ${reps}`;
    })
    .join(', ');
}

export function bestText(kind: BestKind, { value, set }: Best): { figure: string; label: string } {
  switch (kind) {
    case 'tested':
      return { figure: `${value} kg`, label: 'tested 1 rep max' };
    case 'estimated':
      return { figure: `${Math.round(value * 2) / 2} kg`, label: 'estimated 1 rep max' };
    case 'heaviest':
      return { figure: `${value} kg`, label: `heaviest set, ${repsText(set.reps)}` };
    case 'reps':
      return { figure: repsText(value), label: 'in one set' };
    case 'added':
      return { figure: `+${value} kg`, label: `heaviest added weight, ${repsText(set.reps)}` };
  }
}
