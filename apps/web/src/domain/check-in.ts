import type { Day } from './dates';

/** One day of a logged balance. `automatic`: counted at the burn because nobody said otherwise. */
export type BalanceDay = { day: Day; deficitKcal: number; fullLog: boolean; automatic: boolean };
