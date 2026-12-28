import type { Day } from './dates';

export const EXERCISE_KINDS = ['weighted', 'bodyweight'] as const;
export type ExerciseKind = (typeof EXERCISE_KINDS)[number];
export type SetFigures = { weightKg: number | null; reps: number }; // bodyweight: the added weight
export type BestKind = 'tested' | 'estimated' | 'heaviest' | 'reps' | 'added';
export type Best = { value: number; set: SetFigures; day: Day };
export type Bests = Partial<Record<BestKind, Best>>;

// In the order a set that beats more than one is named.
const BEST_KINDS: Record<ExerciseKind, BestKind[]> = {
  weighted: ['tested', 'estimated', 'heaviest'],
  bodyweight: ['reps', 'added'],
};
// Less a hair, because in floating point a rise of exactly 0.5 kg can come out just under it.
const NEW_ESTIMATE_MARGIN_KG = 0.5 - 1e-9;

/** Epley's formula, unrounded. Above 10 reps it gets unreliable. */
export function estimatedMax({ weightKg, reps }: SetFigures): number | null {
  if (weightKg === null || reps < 2 || reps > 10) return null;
  // Multiplying first keeps equal estimates exactly equal (60 x 10 and 75 x 2).
  return (weightKg * (30 + reps)) / 30;
}

function valueOf(kind: BestKind, set: SetFigures): number | null {
  if (kind === 'reps') return set.reps;
  if (kind === 'estimated') return estimatedMax(set);
  if (kind === 'tested' && set.reps !== 1) return null;
  return set.weightKg;
}

/** A total order, so the best kept never depends on the order sets arrive in. */
function better(kind: BestKind, a: Best, b: Best): Best {
  // A heaviest weight is shown with its reps, so more reps at it outranks an earlier day.
  const repsAtWeight = kind === 'heaviest' || kind === 'added' ? b.set.reps - a.set.reps : 0;
  const order =
    b.value - a.value ||
    repsAtWeight ||
    a.day.localeCompare(b.day) ||
    b.set.reps - a.set.reps ||
    (b.set.weightKg ?? -1) - (a.set.weightKg ?? -1);
  return order > 0 ? b : a;
}

export function mergeBests(a: Bests, b: Bests): Bests {
  const merged: Bests = { ...a };
  for (const [kind, best] of Object.entries(b) as [BestKind, Best][]) {
    const standing = merged[kind];
    merged[kind] = standing ? better(kind, standing, best) : best;
  }
  return merged;
}

function bestsOfSet(kind: ExerciseKind, set: SetFigures, day: Day): Bests {
  const bests: Bests = {};
  for (const best of BEST_KINDS[kind]) {
    const value = valueOf(best, set);
    if (value !== null && value > 0) bests[best] = { value, set, day };
  }
  return bests;
}

export function bestsOf(kind: ExerciseKind, sets: { set: SetFigures; day: Day }[]): Bests {
  return sets.reduce<Bests>((bests, { set, day }) => mergeBests(bests, bestsOfSet(kind, set, day)), {});
}

export function mainBest(kind: ExerciseKind, bests: Bests): { kind: BestKind; best: Best } | null {
  const { tested, estimated } = bests;
  let main: BestKind = 'reps';
  if (kind === 'weighted') {
    if (tested && (!estimated || tested.value >= estimated.value)) main = 'tested';
    else main = estimated ? 'estimated' : 'heaviest';
  }
  const best = bests[main];
  return best ? { kind: main, best } : null;
}

/** One mark per set, in order. Null entries are sets not ticked. */
export function newBestMarks(kind: ExerciseKind, before: Bests, sets: (SetFigures | null)[]): (BestKind | null)[] {
  let standing = before;
  return sets.map((set) => {
    if (!set) return null;
    // The day plays no part in the marks: only values are compared.
    const own = bestsOfSet(kind, set, '');
    const mark = BEST_KINDS[kind].find((best) => {
      const value = own[best]?.value;
      // Nothing to beat from before the session means nothing to announce.
      if (value === undefined || !before[best]) return false;
      const over = value - standing[best]!.value;
      return best === 'estimated' ? over >= NEW_ESTIMATE_MARGIN_KG : over > 0;
    });
    standing = mergeBests(standing, own);
    return mark ?? null;
  });
}
