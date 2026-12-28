import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { goal } from '@/db/schema';
import { balanceWindow, CHECK_IN, findCheckIn, type CheckIn } from '@/domain/check-in';
import { addDays, logDayFor } from '@/domain/dates';
import type { GoalVersion } from '@/domain/goal';
import { ValidationError } from './errors';
import { loadGoalScreen, saveGoal } from './goals';
import { loadBalanceDays } from './week';
import { listWeighIns } from './weigh-ins';

/** `key` names exactly what was shown, so a stale page cannot accept something else. */
export type ShownCheckIn = { checkIn: CheckIn; key: string };

/** Rounded, since adding up the same food in another order can move the last digits. */
function keyOf(checkIn: CheckIn): string {
  return JSON.stringify(checkIn, (_, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value));
}

async function load(db: Db, userId: string, now: Date): Promise<(ShownCheckIn & { goal: GoalVersion }) | null> {
  const screen = await loadGoalScreen(db, userId, now);
  if (screen.status === 'incomplete' || screen.current === null) return null;
  const { context, current } = screen;
  const { today } = context;
  if (current.hiddenUntil !== null && current.hiddenUntil > today) return null;
  const weighIns = await listWeighIns(db, userId, '2000-01-01', today);
  const window = balanceWindow(current, weighIns, today);
  const days = window ? await loadBalanceDays(db, userId, window.from, window.to, current.burnAdjustKcal, now) : [];
  const checkIn = findCheckIn({ goal: current, weighIns, context, days });
  return checkIn && { checkIn, key: keyOf(checkIn), goal: current };
}

/** The one suggestion or note to show now, or null. */
export async function loadCheckIn(db: Db, userId: string, now: Date): Promise<ShownCheckIn | null> {
  const found = await load(db, userId, now);
  return found && { checkIn: found.checkIn, key: found.key };
}

/** The check-in that still stands, worked out again from what is stored. */
async function loadSame(db: Db, userId: string, key: string, now: Date): Promise<{ checkIn: CheckIn; goal: GoalVersion }> {
  const found = await load(db, userId, now);
  if (found === null || found.key !== key) {
    throw new ValidationError({ form: 'This suggestion has changed since you opened the page. Look at it again.' });
  }
  return found;
}

/** What accepting changes on the goal as it stands, or null when there is nothing to save. */
function changeFor(checkIn: CheckIn, current: GoalVersion): Partial<GoalVersion> | null {
  switch (checkIn.kind) {
    case 'burn':
      return { burnAdjustKcal: current.burnAdjustKcal + checkIn.changeKcal };
    case 'late':
      if (checkIn.day === null || checkIn.paceKg === null) return null;
      return { targetDay: checkIn.day, paceKind: 'fixed', paceValue: checkIn.paceKg };
    case 'lean':
      return { targetDay: checkIn.day, paceKind: 'percent', paceValue: CHECK_IN.slowPercent };
    default:
      return null;
  }
}

/** Saves what the suggestion with this key offers. Throws `ValidationError` ({ form }) if it is no longer the one to show, or offers nothing to save. */
export async function acceptCheckIn(db: Db, userId: string, key: string, now: Date): Promise<void> {
  const { checkIn, goal: current } = await loadSame(db, userId, key, now);
  if (checkIn.kind === 'reached' && checkIn.canHold) {
    const { targetWeightKg } = checkIn;
    await saveGoal(db, userId, { kind: 'maintenance', choice: 'recommended', targetWeightKg, targetDay: null }, now);
    return;
  }
  const change = changeFor(checkIn, current);
  if (change === null) throw new ValidationError({ form: 'There is nothing to accept here. Change your goal instead.' });
  const today = logDayFor(now);
  const values = { ...current, ...change, startDay: today, hiddenUntil: addDays(today, CHECK_IN.waitDays) };
  await db
    .insert(goal)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: [goal.userId, goal.startDay], set: values });
}

/** Hides suggestions for 14 days, on the goal as it stands. The same check on the key. */
export async function leaveCheckIn(db: Db, userId: string, key: string, now: Date): Promise<void> {
  const { checkIn, goal: current } = await loadSame(db, userId, key, now);
  // Notes suggest nothing, so there is nothing to leave, and hiding them would hide the next suggestion too.
  if (checkIn.kind === 'few_logs' || checkIn.kind === 'burn_limit') {
    throw new ValidationError({ form: 'There is nothing to leave here.' });
  }
  await db
    .update(goal)
    .set({ hiddenUntil: addDays(logDayFor(now), CHECK_IN.waitDays) })
    .where(and(eq(goal.userId, userId), eq(goal.startDay, current.startDay)));
}
