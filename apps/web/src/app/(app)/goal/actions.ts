'use server';

import { requireOwner } from '@/auth/session';
import { TRY_AGAIN } from '@/components/attempt';
import { getDb } from '@/db/client';
import type { GoalKind } from '@/domain/goal';
import { typedNumber } from '@/domain/typed-number';
import { logUnexpected, ValidationError } from '@/server/errors';
import { saveGoal } from '@/server/goals';
import { revalidateScreens } from '../form-fields';

export type GoalErrors = { targetWeightKg?: string; targetDay?: string; form?: string };

/** Saves the plan chosen. The boxes come as typed, so "72,5" is read here as the form reads it. */
export async function saveGoalAction(input: {
  kind: GoalKind;
  choice: 'recommended' | 'own';
  targetWeight: string;
  targetDay: string;
}): Promise<{ ok: true } | { errors: GoalErrors }> {
  const { userId } = await requireOwner();
  try {
    await saveGoal(
      getDb(),
      userId,
      {
        kind: input.kind,
        choice: input.choice,
        targetWeightKg: typedNumber(String(input.targetWeight)),
        targetDay: input.choice === 'own' && input.targetDay !== '' ? input.targetDay : null,
      },
      new Date(),
    );
  } catch (err) {
    if (err instanceof ValidationError) {
      const { targetWeightKg, targetDay, ...rest } = err.fields;
      return { errors: { targetWeightKg, targetDay, form: Object.values(rest)[0] } };
    }
    logUnexpected('Saving a goal', err);
    return { errors: { form: TRY_AGAIN } };
  }
  revalidateScreens();
  return { ok: true };
}
