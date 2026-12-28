'use server';

import { requireOwner } from '@/auth/session';
import { TRY_AGAIN } from '@/components/attempt';
import { getDb } from '@/db/client';
import { acceptCheckIn, leaveCheckIn } from '@/server/check-ins';
import { logUnexpected, ValidationError } from '@/server/errors';
import { revalidateScreens } from '../form-fields';

/** Accepts or leaves the suggestion this key names, if it is still the one to show. */
export async function answerCheckIn(input: {
  key: string;
  answer: 'accept' | 'leave';
}): Promise<{ ok: true } | { error: string }> {
  const { userId } = await requireOwner();
  const answer = input.answer === 'accept' ? acceptCheckIn : leaveCheckIn;
  try {
    await answer(getDb(), userId, String(input.key), new Date());
  } catch (err) {
    if (!(err instanceof ValidationError)) {
      logUnexpected('Answering a check-in', err);
      return { error: TRY_AGAIN };
    }
    // The page was out of date, so it is drawn again along with the message.
    revalidateScreens();
    return { error: Object.values(err.fields)[0] };
  }
  revalidateScreens();
  return { ok: true };
}
