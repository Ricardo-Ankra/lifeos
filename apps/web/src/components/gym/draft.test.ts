import { describe, expect, it } from 'vitest';
import {
  addSession,
  emptyBook,
  type FinishedSession,
  type GymBook,
  type GymExercise,
  type SessionRecord,
} from '@/domain/gym-book';
import type { ExerciseKind } from '@/domain/strength';
import { changeDraft, draftBests, draftMarks, draftStatus, fromFinished, readSet, startDraft, toFinished, type Draft } from './draft';

const DAY = '2026-12-16';
const START = new Date('2026-12-16T11:00:00Z');
const after = (minutes: number, seconds = 0) => new Date(START.getTime() + minutes * 60_000 + seconds * 1000).toISOString();

const bench: GymExercise = { id: 'bench', name: 'Bench press', kind: 'weighted' };
const pull: GymExercise = { id: 'pull', name: 'Pull-ups', kind: 'bodyweight' };
const chest: SessionRecord = {
  id: 'old',
  name: 'Chest',
  day: '2026-12-14',
  startedAt: '2026-12-14T11:00:00.000Z',
  exercises: [
    { exercise: bench, sets: [{ weightKg: 82.5, reps: 5 }, { weightKg: 80, reps: 4 }] },
    { exercise: pull, sets: [{ weightKg: null, reps: 9 }] },
  ],
};
const book: GymBook = addSession(emptyBook(DAY, [bench, pull]), chest);

const start = (over: Partial<Parameters<typeof startDraft>[0]> = {}) =>
  startDraft({ id: 'new', now: START, day: DAY, live: true, book, copy: null, ...over });
const copied = () => start({ copy: chest });
const type = (d: Draft, exercise: number, set: number, weight: string | null, reps?: string) => {
  let next = d;
  if (weight !== null) next = changeDraft(next, { type: 'type', exercise, set, field: 'weight', text: weight });
  if (reps !== undefined) next = changeDraft(next, { type: 'type', exercise, set, field: 'reps', text: reps });
  return next;
};
const tick = (d: Draft, exercise: number, set: number, at = after(10)) => changeDraft(d, { type: 'tick', exercise, set, at });

describe('startDraft', () => {
  it('copies the exercises and sets as text, none ticked, under a new id', () => {
    const draft = copied();
    expect(draft).toMatchObject({ id: 'new', name: 'Chest', day: DAY, live: true, startedAt: '2026-12-16T11:00:00.000Z' });
    expect(draft.exercises).toEqual([
      {
        exercise: bench,
        sets: [
          { weight: '82.5', reps: '5', doneAt: null },
          { weight: '80', reps: '4', doneAt: null },
        ],
      },
      { exercise: pull, sets: [{ weight: '', reps: '9', doneAt: null }] },
    ]);
    expect(draft.book).toBe(book);
  });

  it('starts empty without a session to copy', () => {
    expect(start()).toMatchObject({ name: '', exercises: [] });
  });

  it('starts from a plan, under its name, with the copy’s sets', () => {
    const plan = { id: 'p1', name: 'Legs' };
    const draft = start({ plan });
    expect(draft).toMatchObject({ name: 'Legs', plannedId: 'p1', exercises: [] });
    // The plan's own spelling of the name, over the past session's.
    expect(start({ plan, copy: chest })).toEqual({ ...copied(), name: 'Legs', plannedId: 'p1' });
    const renamed = changeDraft(draft, { type: 'rename', name: 'Push' });
    const sent = toFinished(renamed, { minutes: 60, hard: false });
    expect(sent).toMatchObject({ name: 'Push', plannedId: 'p1' });
    expect(fromFinished(sent, book).plannedId).toBe('p1'); // a refused session, corrected, still ticks off its plan
  });

  it('has no plan id when not started from one', () => {
    // Nor from the session it copies: one still waiting to be sent has the id of its own plan.
    const waiting: FinishedSession = { ...chest, minutes: 45, hard: false, plannedId: 'p1' };
    for (const draft of [start(), start({ copy: waiting })]) {
      const sent = toFinished(draft, { minutes: 60, hard: false });
      expect('plannedId' in draft).toBe(false);
      expect('plannedId' in sent).toBe(false);
      expect('plannedId' in fromFinished(sent, book)).toBe(false);
    }
  });
});

describe('readSet', () => {
  const read = (kind: ExerciseKind, weight: string, reps: string) => readSet(kind, { weight, reps, doneAt: null });

  it.each([
    ['weighted', '82,5', '5', 82.5],
    ['weighted', '82.5', ' 5 ', 82.5],
    ['weighted', '0', '5', 0],
    ['weighted', '500', '5', 500],
    ['bodyweight', '', '5', null],
    ['bodyweight', ' ', '5', null],
    ['bodyweight', '0', '5', null],
    ['bodyweight', '2,5', '5', 2.5],
  ] as const)('reads a %s set typed as "%s" and "%s"', (kind, weight, reps, weightKg) => {
    expect(read(kind, weight, reps)).toEqual({ figures: { weightKg, reps: 5 } });
  });

  it('asks for the weight of a weighted set', () => {
    expect(read('weighted', '  ', '5')).toEqual({ errors: { weight: 'Enter a weight.' } });
  });

  it.each(['500,5', '-1', 'abc', '8 0'])('refuses "%s" as a weight', (weight) => {
    for (const kind of ['weighted', 'bodyweight'] as const) {
      expect(read(kind, weight, '5')).toEqual({ errors: { weight: 'Weight must be from 0 to 500 kg.' } });
    }
  });

  it.each(['', '0', '201', '5,5', '-3', 'x'])('refuses "%s" as reps', (reps) => {
    expect(read('weighted', '80', reps)).toEqual({ errors: { reps: 'Reps must be a whole number from 1 to 200.' } });
  });

  it('names both figures when both are wrong', () => {
    expect(read('weighted', '', '')).toEqual({ errors: { weight: expect.any(String), reps: expect.any(String) } });
  });
});

describe('changeDraft', () => {
  it('renames, and leaves the draft it was given alone', () => {
    const draft = copied();
    const before = structuredClone(draft);
    expect(changeDraft(draft, { type: 'rename', name: 'Push' }).name).toBe('Push');
    expect(draft).toEqual(before);
  });

  it('ticks a set with good figures and unticks it again', () => {
    const ticked = tick(copied(), 0, 0);
    expect(ticked.exercises[0].sets.map((s) => s.doneAt)).toEqual([after(10), null]);
    expect(tick(ticked, 0, 0, after(11)).exercises[0].sets[0].doneAt).toBeNull();
  });

  it('leaves a set with bad figures unticked', () => {
    const draft = type(copied(), 0, 0, '');
    expect(tick(draft, 0, 0)).toBe(draft);
  });

  it('keeps a ticked set ticked while its reps are cleared, and counts it as invalid', () => {
    const draft = type(tick(copied(), 0, 0), 0, 0, null, '');
    expect(draft.exercises[0].sets[0]).toEqual({ weight: '82.5', reps: '', doneAt: after(10) });
    expect(draftStatus(draft)).toMatchObject({ ticked: 1, unticked: 2, invalid: 1 });
    expect(draftStatus(type(draft, 0, 0, null, '6')).invalid).toBe(0);
  });

  it('unticks a set even when its figures have gone bad', () => {
    const draft = type(tick(copied(), 0, 0), 0, 0, null, '');
    expect(tick(draft, 0, 0).exercises[0].sets[0].doneAt).toBeNull();
  });

  it('adds a set with the text of the last one, unticked', () => {
    const draft = changeDraft(tick(type(copied(), 0, 1, '77,5'), 0, 1), { type: 'addSet', exercise: 0 });
    expect(draft.exercises[0].sets).toHaveLength(3);
    expect(draft.exercises[0].sets[2]).toEqual({ weight: '77,5', reps: '4', doneAt: null });
  });

  it('adds a blank set to an exercise left with none', () => {
    const none = changeDraft(copied(), { type: 'removeSet', exercise: 1, set: 0 });
    expect(none.exercises[1].sets).toEqual([]);
    expect(changeDraft(none, { type: 'addSet', exercise: 1 }).exercises[1].sets).toEqual([{ weight: '', reps: '', doneAt: null }]);
  });

  it('removes one set', () => {
    const draft = changeDraft(copied(), { type: 'removeSet', exercise: 0, set: 0 });
    expect(draft.exercises[0].sets).toEqual([{ weight: '80', reps: '4', doneAt: null }]);
  });

  it('adds an exercise with last time\'s sets, as the book knows it', () => {
    // The picker's starter has its own id, and may differ from the book's in spelling and kind.
    const draft = changeDraft(start(), { type: 'addExercise', exercise: { id: 'x', name: ' bench PRESS', kind: 'bodyweight' } });
    expect(draft.exercises).toEqual([copied().exercises[0]]);
  });

  it('adds an exercise never done with one blank set', () => {
    const row: GymExercise = { id: 'row', name: 'Row', kind: 'weighted' };
    expect(changeDraft(start(), { type: 'addExercise', exercise: row }).exercises).toEqual([
      { exercise: row, sets: [{ weight: '', reps: '', doneAt: null }] },
    ]);
  });

  it('does not add an exercise that is already there', () => {
    const draft = copied();
    expect(changeDraft(draft, { type: 'addExercise', exercise: { ...bench, id: 'other', name: 'bench  press' } })).toBe(draft);
    expect(changeDraft(draft, { type: 'addExercise', exercise: { ...bench, name: 'Renamed' } })).toBe(draft);
  });

  it('removes and moves exercises, staying inside the list', () => {
    const draft = copied();
    const names = (d: Draft) => d.exercises.map((e) => e.exercise.id);
    expect(names(changeDraft(draft, { type: 'move', exercise: 1, by: -1 }))).toEqual(['pull', 'bench']);
    expect(names(changeDraft(draft, { type: 'move', exercise: 0, by: 1 }))).toEqual(['pull', 'bench']);
    expect(changeDraft(draft, { type: 'move', exercise: 0, by: -1 })).toBe(draft);
    expect(changeDraft(draft, { type: 'move', exercise: 1, by: 1 })).toBe(draft);
    expect(names(changeDraft(draft, { type: 'removeExercise', exercise: 0 }))).toEqual(['pull']);
  });

  it('stops at 50 sets and 50 exercises', () => {
    let draft = start();
    for (let i = 0; i < 60; i++) {
      draft = changeDraft(draft, { type: 'addExercise', exercise: { id: `e${i}`, name: `Lift ${i}`, kind: 'weighted' } });
      draft = changeDraft(draft, { type: 'addSet', exercise: 0 });
    }
    expect(draft.exercises).toHaveLength(50);
    expect(draft.exercises[0].sets).toHaveLength(50);
  });

  it('ignores a set or exercise that is not there', () => {
    const draft = copied();
    expect(tick(draft, 0, 9)).toBe(draft);
    expect(tick(draft, 9, 0)).toBe(draft);
    expect(changeDraft(draft, { type: 'addSet', exercise: 9 })).toBe(draft);
    expect(changeDraft(draft, { type: 'removeSet', exercise: 0, set: 9 })).toBe(draft);
    expect(changeDraft(draft, { type: 'removeExercise', exercise: 9 })).toBe(draft);
  });
});

describe('draftStatus', () => {
  it('counts the minutes to the last ticked set, whatever order they were ticked in', () => {
    const draft = tick(tick(copied(), 0, 1, after(32)), 0, 0, after(10));
    expect(draftStatus(draft)).toEqual({ ticked: 2, unticked: 1, invalid: 0, minutes: 32 });
  });

  it.each([
    [after(0, 10), 1],
    [after(-30), 1],
    [after(10, 29), 10],
    [after(10, 31), 11],
    [after(3000), 1440],
  ])('keeps minutes whole and from 1 to 1,440 (%s)', (at, minutes) => {
    expect(draftStatus(tick(copied(), 0, 0, at)).minutes).toBe(minutes);
  });

  it('is 1 minute with nothing ticked', () => {
    expect(draftStatus(copied())).toEqual({ ticked: 0, unticked: 3, invalid: 0, minutes: 1 });
  });
});

describe('draftMarks', () => {
  it('marks ticked sets that beat the book as it was at the start', () => {
    // Set 2 beats the old estimate (82.5 x 5), set 1 is not ticked, and the added weight has nothing to beat.
    let draft = type(copied(), 0, 1, '85', '5');
    draft = tick(tick(type(draft, 1, 0, '5', '10'), 0, 1), 1, 0);
    expect(draftMarks(draft)).toEqual([[null, 'estimated'], ['reps']]);
  });

  it('marks nothing for an exercise the book has no best for, or a set with bad figures', () => {
    const fresh = tick(type(changeDraft(start(), { type: 'addExercise', exercise: { id: 'r', name: 'Row', kind: 'weighted' } }), 0, 0, '60', '5'), 0, 0);
    expect(draftMarks(fresh)).toEqual([[null]]);
    const bad = type(tick(type(copied(), 0, 0, '100'), 0, 0), 0, 0, '1000');
    expect(draftMarks(bad)[0]).toEqual([null, null]);
  });
});

describe('draftBests', () => {
  it('names each new best of an exercise once, in order', () => {
    // Two better estimates, then a single: no tested max to beat, but the heaviest yet.
    let draft = changeDraft(type(type(copied(), 0, 0, '85', '5'), 0, 1, '90', '5'), { type: 'addSet', exercise: 0 });
    draft = type(type(draft, 0, 2, '95', '1'), 1, 0, null, '10');
    draft = tick(tick(tick(tick(draft, 0, 0), 0, 1), 0, 2), 1, 0);
    expect(draftMarks(draft)).toEqual([['estimated', 'estimated', 'heaviest'], ['reps']]);
    expect(draftBests(draft)).toEqual([
      { exercise: 'Bench press', kind: 'estimated' },
      { exercise: 'Bench press', kind: 'heaviest' },
      { exercise: 'Pull-ups', kind: 'reps' },
    ]);
  });

  it('has none for a session without marks', () => {
    expect(draftBests(tick(copied(), 0, 0))).toEqual([]);
  });
});

describe('toFinished', () => {
  it('keeps only ticked sets, and drops exercises left with none', () => {
    const draft = tick(type(copied(), 0, 1, '82,5'), 0, 1);
    const finished = toFinished(draft, { minutes: 40, hard: true });
    expect(finished).toEqual({
      id: 'new',
      name: 'Chest',
      day: DAY,
      startedAt: '2026-12-16T11:00:00.000Z',
      minutes: 40,
      hard: true,
      exercises: [{ exercise: bench, sets: [{ weightKg: 82.5, reps: 4 }] }],
    });
    expect('kcal' in finished).toBe(false);
    expect(toFinished(draft, { minutes: 40, hard: true, kcal: 0 }).kcal).toBe(0);
  });

  it('never gives an exercise without sets, even when its only ticked set has bad figures', () => {
    const draft = tick(type(tick(copied(), 1, 0), 1, 0, null, ''), 0, 0);
    expect(toFinished(draft, { minutes: 40, hard: false }).exercises.map((e) => e.exercise.id)).toEqual(['bench']);
  });

  it('calls a session with a blank name "Gym session"', () => {
    const named = (name: string) =>
      toFinished(changeDraft(copied(), { type: 'rename', name }), { minutes: 1, hard: false }).name;
    expect(named('  ')).toBe('Gym session');
    expect(named(' Push ')).toBe('Push');
  });

  it('keeps the day it started on when finished after midnight', () => {
    const late = start({ now: new Date('2026-12-16T21:50:00Z'), copy: chest });
    const finished = toFinished(tick(late, 0, 0, '2026-12-16T22:40:00.000Z'), { minutes: 50, hard: false });
    expect(finished).toMatchObject({ day: DAY, startedAt: '2026-12-16T21:50:00.000Z' });
  });
});

describe('fromFinished', () => {
  const finished: FinishedSession = { ...chest, minutes: 45, hard: true, kcal: 300 };

  it('opens a finished session with every set ticked, and gives the same session back', () => {
    const draft = fromFinished(finished, book);
    expect(draft).toMatchObject({ id: 'old', live: false, day: '2026-12-14' });
    expect(draftStatus(draft)).toEqual({ ticked: 3, unticked: 0, invalid: 0, minutes: 45 });
    expect(toFinished(draft, { minutes: 45, hard: true, kcal: 300 })).toEqual(finished);
  });

  it.each([Number.NaN, 1e20, -5])('opens a session refused for its minutes (%s)', (minutes) => {
    expect(draftStatus(fromFinished({ ...finished, minutes }, book)).ticked).toBe(3);
  });
});
