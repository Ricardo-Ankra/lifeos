/** How a day gone by really went, in the order the choices are shown. */
export const DAY_RATINGS = ['as_logged', 'normal', 'big', 'blowout'] as const;
export type DayRating = (typeof DAY_RATINGS)[number];

/** What each rating eats over the day's burn. Starting guesses, not research figures. */
export const OVER_BURN_KCAL = { normal: 0, big: 500, blowout: 1000 } as const;

export const RATING_LABELS: Record<DayRating, string> = {
  as_logged: 'As logged',
  normal: 'Normal',
  big: 'Big',
  blowout: 'Blowout',
};

/** Every screen shows the minimum rounded to 10, in kcal or kJ, so it can read up to 5 kcal low. */
const ROUNDING_KCAL = 5;

/** Whether what is logged reaches the minimum as the owner sees it. */
export function reachesMinimum(committed: number, minimumKcal: number): boolean {
  return committed > 0 && committed + ROUNDING_KCAL >= minimumKcal;
}

export type CountedDay = {
  /** The intake the day counts at. */
  intake: number;
  /** The rating in force: the owner's, or the automatic one. */
  rating: DayRating;
  byOwner: boolean;
};

/**
 * What a day gone by counts at. With no rating, a day under the minimum almost always means food
 * nobody logged, so it counts at the burn: no deficit. The owner can say the log is right, which
 * counts a light day at the minimum (or the goal intake if higher), or that the day went worse.
 */
export function countPastDay(d: {
  /** Food logged plus every live planned meal. */
  committed: number;
  /** The whole day's burn, workouts included. */
  burn: number;
  floorKcal: number;
  goalIntake: number;
  rating: DayRating | null;
}): CountedDay {
  const { committed, burn, floorKcal, goalIntake } = d;
  // A minimum set above the burn must not turn a logged surplus into "no deficit".
  const fullLog = reachesMinimum(committed, Math.min(floorKcal, burn));
  // With nothing logged there is no log to go by, so As logged says nothing.
  const rating = d.rating === 'as_logged' && committed <= 0 ? null : d.rating;

  if (rating === null) {
    return fullLog
      ? { intake: committed, rating: 'as_logged', byOwner: false }
      : { intake: burn, rating: 'normal', byOwner: false };
  }
  if (rating === 'as_logged') {
    return { intake: fullLog ? committed : Math.max(goalIntake, floorKcal), rating, byOwner: true };
  }
  return { intake: Math.max(committed, burn + OVER_BURN_KCAL[rating]), rating, byOwner: true };
}
