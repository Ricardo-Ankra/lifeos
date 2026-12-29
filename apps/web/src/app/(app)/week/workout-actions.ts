'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { Day } from '@/domain/dates';
import type { DoneWorkout, NewPlannedWorkout } from '@/domain/planned-workouts';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { markWorkoutDone, undoWorkoutDone } from '@/server/planned-log';
import {
  addPlannedWorkouts,
  changePlannedWorkout,
  copyLastWeekWorkouts,
  removePlannedWorkout,
  skipPlannedWorkout,
  unskipPlannedWorkout,
} from '@/server/planned-workouts';
import { planChange, revalidateScreens, type PlanResult } from '../form-fields';

export type FormResult = { ok: true } | { errors: Record<string, string> };

/** Runs one save from a workout form. A refusal comes back under its fields, anything else as `errors.form`. */
async function formChange(what: string, change: (userId: string) => Promise<unknown>): Promise<FormResult> {
  const { userId } = await requireOwner();
  try {
    await change(userId);
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields };
    if (err instanceof NotFoundError) {
      revalidateScreens();
      return { errors: { form: 'Workout not found.' } };
    }
    logUnexpected(what, err);
    return { errors: { form: SOMETHING_WRONG } };
  }
  revalidateScreens();
  return { ok: true };
}

export async function addPlannedWorkoutsAction(input: NewPlannedWorkout): Promise<FormResult> {
  return formChange('Planning a workout', (userId) => addPlannedWorkouts(getDb(), userId, input, new Date()));
}

export async function changePlannedWorkoutAction(
  id: string,
  input: { day: Day; minutes: number; kcal?: number },
): Promise<FormResult> {
  return formChange('Changing a planned workout', (userId) =>
    changePlannedWorkout(getDb(), userId, id, input, new Date()),
  );
}

export async function skipPlannedWorkoutAction(id: string): Promise<PlanResult> {
  return planChange('Skipping a planned workout', (userId) => skipPlannedWorkout(getDb(), userId, id));
}

export async function unskipPlannedWorkoutAction(id: string): Promise<PlanResult> {
  return planChange('Undoing a skipped workout', (userId) => unskipPlannedWorkout(getDb(), userId, id));
}

export async function removePlannedWorkoutAction(id: string): Promise<PlanResult> {
  return planChange('Removing a planned workout', (userId) => removePlannedWorkout(getDb(), userId, id));
}

export async function copyLastWeekWorkoutsAction(weekStart: Day): Promise<PlanResult> {
  return planChange("Copying last week's workouts", (userId) =>
    copyLastWeekWorkouts(getDb(), userId, weekStart, new Date()),
  );
}

export async function markWorkoutDoneAction(workout: DoneWorkout): Promise<PlanResult> {
  return planChange('Marking a workout done', (userId) => markWorkoutDone(getDb(), userId, workout, new Date()));
}

export async function undoWorkoutDoneAction(plannedId: string): Promise<PlanResult> {
  return planChange('Undoing a done workout', (userId) => undoWorkoutDone(getDb(), userId, plannedId));
}
