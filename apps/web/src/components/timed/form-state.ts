import type { Day } from '@/domain/dates';
import {
  isStation,
  RUN_TARGETS,
  SIM_RUN_METRES,
  STATION_INFO,
  STATIONS,
  type Division,
  type PlacedResult,
  type Station,
  type TimedInput,
  type TimedKind,
} from '@/domain/timed';
import { readTime, timeText } from '@/domain/timed-text';
import { typedNumber } from '@/domain/typed-number';
import { KCAL_MESSAGE, MAX_KCAL, MAX_MINUTES, MIN_MINUTES, MINUTES_MESSAGE, WHOLE_MINUTES_MESSAGE } from '@/domain/workout-limits';
import type { TimedWorkout } from '@/server/timed';

// What is typed on the run and Hyrox screen, and how it becomes what is sent. All boxes hold text.

export type RowEvent = Station | 'run';
export type Row = { id: number; event: RowEvent; amount: string; weight: string; time: string };
export type LastStations = Partial<Record<string, { metres: number | null; reps: number | null; weightKg: number | null }>>;
export type Errors = Record<string, string>;

export type TimedForm = {
  kind: TimedKind;
  day: Day;
  name: string;
  kcal: string;
  /** A run's distance in km. */
  distance: string;
  /** A run's or a sim's whole time. */
  time: string;
  /** The fastest part of a run, by its metres. */
  fastest: Record<string, string>;
  /** How long a Hyrox session took, rests included. */
  minutes: string;
  rows: Row[];
  division: Division | '';
  /** A sim's splits, by position. */
  splits: Record<string, string>;
};

const DISTANCE = 'Enter a distance up to 200 km.';
const TIME = 'Enter the time, such as 24:31.';
const WEIGHT = 'Enter a weight from 0 to 500 kg.';
const MAX_METRES = 200_000;
const MAX_SECONDS = 86_400;

export const blankForm = (day: Day): TimedForm => ({
  kind: 'run', day, name: '', kcal: '', distance: '', time: '', fastest: {}, minutes: '', rows: [], division: '', splits: {},
});

/** A sim in race order: a run before each station. */
export const SIM_SLOTS: { position: number; event: RowEvent; label: string }[] = STATIONS.flatMap((station, i) => [
  { position: 2 * i + 1, event: 'run' as const, label: `Run ${i + 1}` },
  { position: 2 * i + 2, event: station, label: STATION_INFO[station].label },
]);

export const measureOf = (event: RowEvent) => (event === 'run' ? 'metres' : STATION_INFO[event].measure);
export const weighs = (event: RowEvent) => event !== 'run' && STATION_INFO[event].weights !== null;

/** The distances that could be the fastest part of a run this long. */
export function partsOf(distance: string) {
  const metres = Math.round(typedNumber(distance) * 1000);
  return RUN_TARGETS.filter((t) => t.metres < metres);
}

/** A row turned to another station: at the figures it was last done at, else at the race's distance. The time stays. */
export function chooseEvent(row: Row, event: RowEvent, last: LastStations): Row {
  const before = last[event];
  const standard = event === 'run' ? SIM_RUN_METRES : STATION_INFO[event].standard;
  return {
    ...row,
    event,
    amount: String(before?.metres ?? before?.reps ?? standard),
    weight: weighs(event) && before?.weightKg != null ? String(before.weightKg) : '',
  };
}

export function addRow(rows: Row[], last: LastStations): Row[] {
  const previous = rows.at(-1)?.event;
  const next = previous && isStation(previous) ? STATIONS[(STATIONS.indexOf(previous) + 1) % STATIONS.length] : STATIONS[0];
  const id = Math.max(0, ...rows.map((r) => r.id)) + 1;
  return [...rows, chooseEvent({ id, event: next, amount: '', weight: '', time: '' }, next, last)];
}

const NONE = { metres: null, reps: null, weightKg: null, division: null };

function seconds(text: string): number | null {
  const read = readTime(text);
  return read !== null && read > 0 && read <= MAX_SECONDS ? read : null;
}

/** A phone's date box can be cleared. */
export const isDay = (text: unknown): text is Day => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text);

const isBlank = (text: string | undefined) => !text || text.trim() === '';

/** What to send, or a message for each box that is wrong. */
export function readForm(
  form: TimedForm,
  about: { id: string; plannedId?: string },
): { input: TimedInput } | { errors: Errors } {
  const errors: Errors = {};
  const results: PlacedResult[] = [];
  const time = (text: string, field: string): number => {
    const read = seconds(text);
    if (read === null) errors[field] = TIME;
    return read ?? 0;
  };

  let minutes: number | undefined;
  if (form.kind === 'run') {
    const metres = Math.round(typedNumber(form.distance) * 1000);
    if (!(metres >= 1 && metres <= MAX_METRES)) errors.distance = DISTANCE;
    results.push({ ...NONE, event: 'run', metres, seconds: time(form.time, 'time'), position: 0 });
    for (const part of partsOf(form.distance)) {
      const typed = form.fastest[part.metres];
      if (isBlank(typed)) continue;
      const read = time(typed, `fastest-${part.metres}`);
      results.push({ ...NONE, event: 'run', metres: part.metres, seconds: read, position: results.length });
    }
  } else if (form.kind === 'sim') {
    if (form.division === '') errors.division = 'Choose a division.';
    const division = form.division || null;
    results.push({ ...NONE, event: 'sim', division, seconds: time(form.time, 'time'), position: 0 });
    for (const { position, event } of SIM_SLOTS) {
      const typed = form.splits[position];
      if (isBlank(typed)) continue;
      const read = time(typed, `split-${position}`);
      if (event === 'run') {
        results.push({ ...NONE, event, metres: SIM_RUN_METRES, seconds: read, position });
      } else {
        const { measure, standard, weights } = STATION_INFO[event];
        const weightKg = weights && division ? weights[division] : null;
        results.push({ ...NONE, event, [measure]: standard, weightKg, seconds: read, position });
      }
    }
  } else {
    minutes = typedNumber(form.minutes);
    if (!(minutes >= MIN_MINUTES && minutes <= MAX_MINUTES)) errors.minutes = MINUTES_MESSAGE;
    else if (!Number.isInteger(minutes)) errors.minutes = WHOLE_MINUTES_MESSAGE;
    if (form.rows.length === 0) errors.rows = 'Add at least one time.';
    form.rows.forEach(({ id, event, ...typed }, position) => {
      const measure = measureOf(event);
      const amount = typedNumber(typed.amount);
      const most = measure === 'metres' ? MAX_METRES : 1000;
      if (!(Number.isInteger(amount) && amount >= 1 && amount <= most)) {
        errors[`row-${id}-amount`] = measure === 'metres' ? 'Enter whole metres.' : 'Enter the reps, up to 1,000.';
      }
      const weightKg = weighs(event) ? typedNumber(typed.weight) : null;
      if (weightKg !== null && !(weightKg >= 0 && weightKg <= 500)) errors[`row-${id}-weight`] = WEIGHT;
      results.push({ ...NONE, event, [measure]: amount, weightKg, seconds: time(typed.time, `row-${id}-time`), position });
    });
  }

  if (!isDay(form.day)) errors.day = 'Choose the day.';
  const kcal = isBlank(form.kcal) ? undefined : typedNumber(form.kcal);
  if (kcal !== undefined && !(kcal >= 0 && kcal <= MAX_KCAL)) errors.kcal = KCAL_MESSAGE;
  if (Object.keys(errors).length > 0) return { errors };
  return {
    input: {
      id: about.id,
      kind: form.kind,
      day: form.day,
      name: form.name.trim(),
      ...(kcal !== undefined && { kcal }),
      ...(minutes !== undefined && { minutes }),
      results,
      ...(about.plannedId && { plannedId: about.plannedId }),
    },
  };
}

/** The messages still true after a change, so one goes as its box is put right and none comes up while typing. */
export function stillWrong(shown: Errors, form: TimedForm): Errors {
  const read = readForm(form, { id: '' });
  const now = 'errors' in read ? read.errors : {};
  return Object.fromEntries(Object.entries(now).filter(([field]) => field in shown));
}

/** A saved workout as its form opens with it. An estimate and a given name are left blank, so both follow the figures. */
export function formOf(workout: TimedWorkout): TimedForm {
  const { kind, results } = workout;
  const [whole, ...parts] = results;
  const form: TimedForm = {
    ...blankForm(workout.day),
    kind,
    name: workout.ownName ? workout.name : '',
    kcal: workout.isEstimate ? '' : String(workout.kcal),
  };
  if (kind === 'hyrox') {
    const rows = results.flatMap(({ event, metres, reps, weightKg, seconds: s }, i): Row[] =>
      event === 'sim'
        ? []
        : [{ id: i + 1, event, amount: String(metres ?? reps ?? ''), weight: weightKg === null ? '' : String(weightKg), time: timeText(s) }],
    );
    return { ...form, minutes: String(workout.minutes), rows };
  }
  form.time = timeText(whole.seconds);
  if (kind === 'run') {
    form.distance = String((whole.metres ?? 0) / 1000);
    form.fastest = Object.fromEntries(parts.map((p) => [String(p.metres), timeText(p.seconds)]));
  } else {
    form.division = whole.division ?? '';
    form.splits = Object.fromEntries(parts.map((p) => [String(p.position), timeText(p.seconds)]));
  }
  return form;
}
