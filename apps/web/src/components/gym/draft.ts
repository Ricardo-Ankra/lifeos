import type { Day } from '@/domain/dates';
import {
  DEFAULT_SESSION_NAME,
  findExercise,
  type BookExercise,
  type FinishedSession,
  type GymBook,
  type GymExercise,
  type SessionRecord,
} from '@/domain/gym-book';
import { normaliseName } from '@/domain/nutrition';
import { newBestMarks, type BestKind, type ExerciseKind, type SetFigures } from '@/domain/strength';
import { typedNumber } from '@/domain/typed-number';
import type { PlanAsked } from './gym-address';

export type DraftSet = { weight: string; reps: string; doneAt: string | null }; // text as typed
export type DraftExercise = { exercise: GymExercise; sets: DraftSet[] };
/** A session being logged. `book` is the history as it was at the start, so the marks do not move. */
export type Draft = {
  id: string;
  name: string;
  day: Day;
  live: boolean;
  startedAt: string;
  exercises: DraftExercise[];
  book: GymBook;
  /** The plan it was started from, which it ticks off whatever it is called by then. */
  plannedId?: string;
};
export type DraftAction =
  | { type: 'rename'; name: string }
  | { type: 'type'; exercise: number; set: number; field: 'weight' | 'reps'; text: string }
  | { type: 'tick'; exercise: number; set: number; at: string }
  | { type: 'addSet'; exercise: number }
  | { type: 'removeSet'; exercise: number; set: number }
  | { type: 'addExercise'; exercise: GymExercise }
  | { type: 'removeExercise'; exercise: number }
  | { type: 'move'; exercise: number; by: -1 | 1 };

export const MAX_EXERCISES = 50;
export const MAX_SETS = 50;
const MAX_WEIGHT_KG = 500;
const MAX_REPS = 200;
const MAX_MINUTES = 1440;
const MINUTE_MS = 60_000;

const BLANK_SET: DraftSet = { weight: '', reps: '', doneAt: null };

const asText = ({ weightKg, reps }: SetFigures, doneAt: string | null = null): DraftSet => ({
  weight: weightKg === null ? '' : String(weightKg),
  reps: String(reps),
  doneAt,
});

const wholeMinutes = (minutes: number) => Math.min(MAX_MINUTES, Math.max(1, Math.round(minutes) || 1));

/** What the history holds for an exercise, by id or else by name. */
export function heldIn(book: GymBook, { id, name }: GymExercise): BookExercise | undefined {
  return book.exercises.find((held) => held.id === id) ?? findExercise(book, name);
}

export function startDraft({
  id,
  now,
  day,
  live,
  book,
  copy,
  plan,
}: {
  id: string;
  now: Date;
  day: Day;
  live: boolean;
  book: GymBook;
  copy: SessionRecord | null;
  plan?: PlanAsked;
}): Draft {
  return {
    id,
    name: plan?.name ?? copy?.name ?? '',
    day,
    live,
    startedAt: now.toISOString(),
    exercises: (copy?.exercises ?? []).map(({ exercise, sets }) => ({ exercise, sets: sets.map((set) => asText(set)) })),
    book,
    ...(plan ? { plannedId: plan.id } : {}),
  };
}

export function readSet(
  kind: ExerciseKind,
  set: DraftSet,
): { figures: SetFigures } | { errors: { weight?: string; reps?: string } } {
  const errors: { weight?: string; reps?: string } = {};
  const blank = set.weight.trim() === '';
  const weight = blank ? 0 : typedNumber(set.weight);
  if (blank && kind === 'weighted') errors.weight = 'Enter a weight.';
  else if (!(weight >= 0 && weight <= MAX_WEIGHT_KG)) errors.weight = `Weight must be from 0 to ${MAX_WEIGHT_KG} kg.`;

  const reps = typedNumber(set.reps);
  if (!(Number.isInteger(reps) && reps >= 1 && reps <= MAX_REPS)) {
    errors.reps = `Reps must be a whole number from 1 to ${MAX_REPS}.`;
  }
  if (errors.weight || errors.reps) return { errors };
  return { figures: { weightKg: kind === 'bodyweight' && weight === 0 ? null : weight, reps } };
}

function figuresOf(kind: ExerciseKind, set: DraftSet): SetFigures | null {
  const read = readSet(kind, set);
  return 'figures' in read ? read.figures : null;
}

const replaceAt = <T>(list: T[], index: number, next: T) => list.map((item, i) => (i === index ? next : item));
const without = <T>(list: T[], index: number) => list.filter((_, i) => i !== index);

/** The same draft back means nothing changed. */
export function changeDraft(draft: Draft, action: DraftAction): Draft {
  if (action.type === 'rename') return { ...draft, name: action.name };

  const { exercises } = draft;
  if (action.type === 'addExercise') {
    // The book's own exercise wins, as the server's will, so its kind and history are used.
    const held = heldIn(draft.book, action.exercise);
    const exercise = held ? { id: held.id, name: held.name, kind: held.kind } : action.exercise;
    const taken = exercises.some(
      (other) => other.exercise.id === exercise.id || normaliseName(other.exercise.name) === normaliseName(exercise.name),
    );
    if (taken || exercises.length >= MAX_EXERCISES) return draft;
    const sets = held?.last?.sets.map((set) => asText(set)) ?? [BLANK_SET];
    return { ...draft, exercises: [...exercises, { exercise, sets }] };
  }

  const entry = exercises[action.exercise];
  if (!entry) return draft;
  const withSets = (sets: DraftSet[]): Draft => ({
    ...draft,
    exercises: replaceAt(exercises, action.exercise, { ...entry, sets }),
  });

  switch (action.type) {
    case 'removeExercise':
      return { ...draft, exercises: without(exercises, action.exercise) };
    case 'move': {
      const to = action.exercise + action.by;
      const other = exercises[to];
      if (!other) return draft;
      return { ...draft, exercises: replaceAt(replaceAt(exercises, to, entry), action.exercise, other) };
    }
    case 'addSet': {
      if (entry.sets.length >= MAX_SETS) return draft;
      return withSets([...entry.sets, { ...(entry.sets.at(-1) ?? BLANK_SET), doneAt: null }]);
    }
  }

  const set = entry.sets[action.set];
  if (!set) return draft;
  switch (action.type) {
    case 'removeSet':
      return withSets(without(entry.sets, action.set));
    case 'type':
      return withSets(replaceAt(entry.sets, action.set, { ...set, [action.field]: action.text }));
    case 'tick':
      if (!set.doneAt && !figuresOf(entry.exercise.kind, set)) return draft;
      return withSets(replaceAt(entry.sets, action.set, { ...set, doneAt: set.doneAt ? null : action.at }));
  }
}

/** `invalid` counts ticked sets whose figures no longer read. They are in `ticked` too. */
export function draftStatus(draft: Draft): { ticked: number; unticked: number; invalid: number; minutes: number } {
  const sets = draft.exercises.flatMap(({ exercise, sets: own }) => own.map((set) => ({ kind: exercise.kind, set })));
  const ticked = sets.filter(({ set }) => set.doneAt);
  const start = Date.parse(draft.startedAt);
  const last = Math.max(start, ...ticked.map(({ set }) => Date.parse(set.doneAt!)));
  return {
    ticked: ticked.length,
    unticked: sets.length - ticked.length,
    invalid: ticked.filter(({ kind, set }) => !figuresOf(kind, set)).length,
    minutes: wholeMinutes((last - start) / MINUTE_MS),
  };
}

/** One mark per set of each exercise, in order. */
export function draftMarks(draft: Draft): (BestKind | null)[][] {
  return draft.exercises.map(({ exercise, sets }) =>
    newBestMarks(
      exercise.kind,
      heldIn(draft.book, exercise)?.bests ?? {},
      sets.map((set) => (set.doneAt ? figuresOf(exercise.kind, set) : null)),
    ),
  );
}

export type NewBest = { exercise: string; kind: BestKind };

/** Each new best of the session once, in the order they came. */
export function draftBests(draft: Draft): NewBest[] {
  return draftMarks(draft).flatMap((marks, i) =>
    [...new Set(marks)].flatMap((kind) => (kind ? [{ exercise: draft.exercises[i].exercise.name, kind }] : [])),
  );
}

/** Ticked sets only. The screen does not finish while `draftStatus` counts an invalid one, since those cannot be sent. */
export function toFinished(
  draft: Draft,
  { minutes, hard, kcal }: { minutes: number; hard: boolean; kcal?: number },
): FinishedSession {
  const { id, day, startedAt, plannedId } = draft;
  return {
    id,
    name: draft.name.trim() || DEFAULT_SESSION_NAME,
    day,
    startedAt,
    exercises: draft.exercises
      .map(({ exercise, sets }) => ({
        exercise,
        sets: sets.flatMap((set) => (set.doneAt && figuresOf(exercise.kind, set)) || []),
      }))
      .filter(({ sets }) => sets.length > 0),
    minutes,
    hard,
    ...(kcal === undefined ? {} : { kcal }),
    ...(plannedId === undefined ? {} : { plannedId }),
  };
}

/** A finished session opened for editing, with every set ticked. */
export function fromFinished(session: FinishedSession, book: GymBook): Draft {
  const { id, name, day, startedAt, plannedId } = session;
  // Ticked at its end, so draftStatus gives back its minutes. They may be out of range: it can be what was refused.
  const doneAt = new Date(Date.parse(startedAt) + wholeMinutes(session.minutes) * MINUTE_MS).toISOString();
  return {
    id,
    name,
    day,
    live: false,
    startedAt,
    exercises: session.exercises.map(({ exercise, sets }) => ({ exercise, sets: sets.map((set) => asText(set, doneAt)) })),
    book,
    ...(plannedId === undefined ? {} : { plannedId }),
  };
}
