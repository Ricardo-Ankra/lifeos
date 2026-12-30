import type { ActivityKey } from './activities';
import type { Day } from './dates';

// Runs, Hyrox stations and full sims: workouts measured by the clock.

/** What was logged: one run, any mix of stations and runs, or a full sim. */
export const TIMED_KINDS = ['run', 'hyrox', 'sim'] as const;
export type TimedKind = (typeof TIMED_KINDS)[number];

export const DIVISIONS = ['women-open', 'women-pro', 'men-open', 'men-pro'] as const;
export type Division = (typeof DIVISIONS)[number];
export const DIVISION_NAMES: Record<Division, string> = {
  'women-open': 'Women Open',
  'women-pro': 'Women Pro',
  'men-open': 'Men Open',
  'men-pro': 'Men Pro',
};

/** In race order. */
export const STATIONS = [
  'skierg',
  'sled-push',
  'sled-pull',
  'burpee-broad-jumps',
  'row',
  'farmers-carry',
  'sandbag-lunges',
  'wall-balls',
] as const;
export type Station = (typeof STATIONS)[number];

export const TIMED_EVENTS = ['run', 'sim', ...STATIONS] as const;
export type TimedEvent = (typeof TIMED_EVENTS)[number];

type StationInfo = {
  label: string;
  measure: 'metres' | 'reps';
  /** The race's distance or reps. */
  standard: number;
  /** The race's weights, sled included. Null for a station without one. */
  weights: Record<Division, number> | null;
  /** The weight is that of one hand's kettlebell. */
  perHand?: boolean;
};

const weights = (womenOpen: number, middle: number, menPro: number): Record<Division, number> => ({
  'women-open': womenOpen,
  'women-pro': middle,
  'men-open': middle,
  'men-pro': menPro,
});

/** From the HYROX singles rulebook, season 26/27, sections 4.1 and 8. */
export const STATION_INFO: Record<Station, StationInfo> = {
  skierg: { label: 'SkiErg', measure: 'metres', standard: 1000, weights: null },
  'sled-push': { label: 'Sled push', measure: 'metres', standard: 50, weights: weights(102, 152, 202) },
  'sled-pull': { label: 'Sled pull', measure: 'metres', standard: 50, weights: weights(78, 103, 153) },
  'burpee-broad-jumps': { label: 'Burpee broad jumps', measure: 'metres', standard: 80, weights: null },
  row: { label: 'Rowing', measure: 'metres', standard: 1000, weights: null },
  'farmers-carry': { label: 'Farmers carry', measure: 'metres', standard: 200, weights: weights(16, 24, 32), perHand: true },
  'sandbag-lunges': { label: 'Sandbag lunges', measure: 'metres', standard: 100, weights: weights(10, 20, 30) },
  'wall-balls': { label: 'Wall balls', measure: 'reps', standard: 100, weights: weights(4, 6, 9) },
};

export const SIM_RUN_METRES = 1000;

export const isStation = (event: string): event is Station => (STATIONS as readonly string[]).includes(event);

export function eventName(event: TimedEvent): string {
  if (event === 'run') return 'Runs';
  return event === 'sim' ? 'Hyrox sim' : STATION_INFO[event].label;
}

/** The distances a run is timed over. */
export const RUN_TARGETS = [
  { metres: 1000, label: '1 km' },
  { metres: 5000, label: '5 km' },
  { metres: 10_000, label: '10 km' },
  { metres: 21_097, label: 'Half marathon' },
  { metres: 42_195, label: 'Marathon' },
] as const;

/** A watch rarely stops on the metre, so a run counts for a distance it covers with this much to spare. */
const SPARE = 0.03;

export type TimedResult = {
  event: TimedEvent;
  metres: number | null;
  reps: number | null;
  weightKg: number | null;
  /** Only a sim has one. It stands for the weights of all its stations. */
  division: Division | null;
  seconds: number;
};

/** `at` orders results within a day. An earlier best, from before LifeOS, has no workout. */
export type DatedResult = TimedResult & { id: string; day: Day; at: string; workoutId: string | null };

/** What a time can be compared with: the same distance or reps, at the same weight. */
export type Variation = { key: string; label: string };

const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

export function variationsOf({ event, metres, reps, weightKg, division }: TimedResult): Variation[] {
  if (event === 'run') {
    return RUN_TARGETS.filter((t) => metres !== null && metres >= t.metres && metres <= t.metres * (1 + SPARE)).map(
      (t) => ({ key: `run:${t.metres}`, label: t.label }),
    );
  }
  if (event === 'sim') return division ? [{ key: `sim:${division}`, label: DIVISION_NAMES[division] }] : [];
  const amount = metres !== null ? `${thousands(metres)} m` : `${thousands(reps ?? 0)} ${reps === 1 ? 'rep' : 'reps'}`;
  const weight = weightKg === null ? '' : ` at ${STATION_INFO[event].perHand ? '2 x ' : ''}${weightKg} kg`;
  return [{ key: `${event}:${metres ?? ''}:${reps ?? ''}:${weightKg ?? ''}`, label: amount + weight }];
}

const byTime = (a: { day: Day; at: string }, b: { day: Day; at: string }) =>
  a.day.localeCompare(b.day) || a.at.localeCompare(b.at);

export type BestRow = Variation & { event: TimedEvent; best: DatedResult; latest: Day };

/** The fastest of each variation. Of equal times the earliest stands. */
export function bestsByKey(results: DatedResult[]): Map<string, BestRow> {
  const bests = new Map<string, BestRow>();
  for (const result of [...results].sort(byTime)) {
    for (const variation of variationsOf(result)) {
      const standing = bests.get(variation.key);
      bests.set(variation.key, {
        ...variation,
        event: result.event,
        best: standing && standing.best.seconds <= result.seconds ? standing.best : result,
        latest: result.day,
      });
    }
  }
  return bests;
}

/** The furthest run. Of equal distances the earliest stands. */
export function longestRun(results: DatedResult[]): DatedResult | null {
  return [...results]
    .filter((r) => r.event === 'run' && r.metres !== null)
    .sort(byTime)
    .reduce<DatedResult | null>((longest, r) => (longest && longest.metres! >= r.metres! ? longest : r), null);
}

/** The bests a workout sets over the results before it. A first time has nothing to beat, so it is not one. */
export function newBests(before: DatedResult[], results: TimedResult[]): string[] {
  const standing = bestsByKey(before);
  const names = new Map<string, string>();
  for (const result of results) {
    for (const { key, label } of variationsOf(result)) {
      const beaten = standing.get(key);
      if (!beaten || result.seconds >= beaten.best.seconds) continue;
      names.set(key, result.event === 'run' ? `${label} run` : `${eventName(result.event)}, ${label}`);
    }
  }
  return [...names.values()];
}

/** One row a best for the lists: runs by distance, then sims, then each station as it was last done. */
export function timesRows(results: DatedResult[]): BestRow[] {
  const bests = [...bestsByKey(results).values()];
  const latestFirst = (a: BestRow, b: BestRow) => b.latest.localeCompare(a.latest);
  const runs = bests.filter((b) => b.event === 'run').sort((a, b) => a.best.metres! - b.best.metres!);
  const sims = bests.filter((b) => b.event === 'sim').sort(latestFirst);
  const stations = STATIONS.flatMap((s) => bests.filter((b) => b.event === s).sort(latestFirst).slice(0, 1));
  return [...runs, ...sims, ...stations];
}

/** The rows for the Progress tab: the 5 km, the 10 km and the latest sim, then whatever was done last. */
export function shortTimes(rows: BestRow[], most = 6): BestRow[] {
  const sim = rows.find((r) => r.event === 'sim');
  const first = rows.filter((r) => r.key === 'run:5000' || r.key === 'run:10000' || r === sim);
  const others = rows.filter((r) => !first.includes(r)).sort((a, b) => b.latest.localeCompare(a.latest));
  return [...first, ...others].slice(0, most);
}

/** The variation done on the most days, one point a day at that day's fastest. */
export function trendOf(results: DatedResult[]): { label: string; points: { day: Day; value: number }[] } | null {
  const found = new Map<string, { label: string; latest: string; days: Map<Day, number> }>();
  for (const result of [...results].sort(byTime)) {
    for (const { key, label } of variationsOf(result)) {
      const entry = found.get(key) ?? { label, latest: '', days: new Map<Day, number>() };
      entry.days.set(result.day, Math.min(entry.days.get(result.day) ?? Infinity, result.seconds));
      entry.latest = result.day;
      found.set(key, entry);
    }
  }
  const [most] = [...found.values()].sort((a, b) => b.days.size - a.days.size || b.latest.localeCompare(a.latest));
  return most ? { label: most.label, points: [...most.days].map(([day, value]) => ({ day, value })) } : null;
}

/** The activity a run's energy is estimated from, by its pace in seconds a km. */
export function runActivity(metres: number, seconds: number): ActivityKey {
  const pace = seconds / (metres / 1000);
  if (pace <= 405) return 'run';
  return pace <= 600 ? 'jog' : 'brisk-walk';
}

/** `position` 0 is a run's or a sim's whole time. The rest of a sim are 1 to 16, in race order. */
export type PlacedResult = TimedResult & { position: number };

/**
 * What the screen sends. The phone makes `id`, so sending it twice saves it once. `minutes` is only for a Hyrox
 * session, which has rests between its times. `kcal` left out asks for an estimate.
 */
export type TimedInput = {
  id: string;
  kind: TimedKind;
  day: Day;
  name: string;
  kcal?: number;
  minutes?: number;
  results: PlacedResult[];
  plannedId?: string;
};

/** What a workout is called when no name was typed. */
export function timedName(kind: TimedKind, metres: number | null, distance: (metres: number) => string): string {
  if (kind === 'run') return `${distance(metres ?? 0)} run`;
  return kind === 'sim' ? 'Hyrox sim' : 'Hyrox session';
}
