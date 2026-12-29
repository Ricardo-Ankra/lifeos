import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';

// What the screens get back. Only the database work is replaced.
const add = vi.fn();
const change = vi.fn();
const unskip = vi.fn();
const remove = vi.fn();
const copy = vi.fn();
const skip = vi.fn();
const mark = vi.fn();
const undo = vi.fn();
const revalidatePath = vi.fn();

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => 'db' }));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('@/server/planned-log', () => ({
  markWorkoutDone: (...args: unknown[]) => mark(...args),
  undoWorkoutDone: (...args: unknown[]) => undo(...args),
}));
vi.mock('@/server/planned-workouts', () => ({
  addPlannedWorkouts: (...args: unknown[]) => add(...args),
  changePlannedWorkout: (...args: unknown[]) => change(...args),
  skipPlannedWorkout: (...args: unknown[]) => skip(...args),
  unskipPlannedWorkout: (...args: unknown[]) => unskip(...args),
  removePlannedWorkout: (...args: unknown[]) => remove(...args),
  copyLastWeekWorkouts: (...args: unknown[]) => copy(...args),
}));

import {
  addPlannedWorkoutsAction,
  changePlannedWorkoutAction,
  copyLastWeekWorkoutsAction,
  markWorkoutDoneAction,
  removePlannedWorkoutAction,
  skipPlannedWorkoutAction,
  undoWorkoutDoneAction,
  unskipPlannedWorkoutAction,
} from './workout-actions';

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const input = { kind: 'gym', name: 'Legs', minutes: 60, days: ['2026-12-17'] } as const;
const figures = { day: '2026-12-17', minutes: 45 };
const workout = {
  workoutId: 'd1',
  plannedId: 'w1',
  name: 'HIIT',
  activity: 'hiit',
  minutes: 45,
  day: '2026-12-17',
} as const;
const forms = [
  ['addPlannedWorkoutsAction', add, () => addPlannedWorkoutsAction({ ...input, days: [...input.days] }), [input, expect.any(Date)]],
  ['changePlannedWorkoutAction', change, () => changePlannedWorkoutAction('w1', figures), ['w1', figures, expect.any(Date)]],
] as const;

describe.each(forms)('%s', (_name, server, action, args) => {
  it('says it went through, and reads the screens again', async () => {
    expect(await action()).toEqual({ ok: true });
    expect(server).toHaveBeenCalledWith('db', 'u1', ...args);
    expect(revalidatePath).toHaveBeenCalledWith('/week');
  });

  it('gives a refusal under its fields', async () => {
    server.mockRejectedValueOnce(new ValidationError({ minutes: 'Too long.', days: 'Choose from 1 to 7 days.' }));
    expect(await action()).toEqual({ errors: { minutes: 'Too long.', days: 'Choose from 1 to 7 days.' } });
  });

  it('says when the workout has gone, and reads the screens again', async () => {
    server.mockRejectedValueOnce(new NotFoundError('Planned workout'));
    expect(await action()).toEqual({ errors: { form: 'Workout not found.' } });
    expect(revalidatePath).toHaveBeenCalledWith('/week');
  });

  it('gives a plain message for a surprise, and logs none of what was typed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    server.mockRejectedValueOnce(new Error('insert failed: Legs'));
    expect(await action()).toEqual({ errors: { form: SOMETHING_WRONG } });
    expect(log.mock.calls.flat().join()).not.toContain('Legs');
  });
});

const buttons = [
  ['skipPlannedWorkoutAction', skip, () => skipPlannedWorkoutAction('w1'), ['w1']],
  ['unskipPlannedWorkoutAction', unskip, () => unskipPlannedWorkoutAction('w1'), ['w1']],
  ['removePlannedWorkoutAction', remove, () => removePlannedWorkoutAction('w1'), ['w1']],
  ['copyLastWeekWorkoutsAction', copy, () => copyLastWeekWorkoutsAction('2026-12-14'), ['2026-12-14', expect.any(Date)]],
  ['markWorkoutDoneAction', mark, () => markWorkoutDoneAction(workout), [workout, expect.any(Date)]],
  ['undoWorkoutDoneAction', undo, () => undoWorkoutDoneAction('w1'), ['w1']],
] as const;

describe.each(buttons)('%s', (_name, server, action, args) => {
  it('makes the change for the owner', async () => {
    expect(await action()).toEqual({});
    expect(server).toHaveBeenCalledWith('db', 'u1', ...args);
    expect(revalidatePath).toHaveBeenCalledWith('/week');
  });

  it('says why it could not', async () => {
    server.mockRejectedValueOnce(new ValidationError({ form: 'This workout is already done.' }));
    expect(await action()).toEqual({ error: 'This workout is already done.' });
  });
});
