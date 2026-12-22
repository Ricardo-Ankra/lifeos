import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { foodLog, planItem, planItemEater } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { ensureOwnerEater } from './eaters';
import { isUniqueViolation, NotFoundError, ValidationError } from './errors';
import { logRecipe } from './food-log';
import { checkId } from './schemas';

const UNDO_CONFIRM_MESSAGE = 'Undo the confirm first.';
const UNDO_SKIP_MESSAGE = 'Undo the skip first.';
const TOO_EARLY_MESSAGE = 'You can confirm a meal on its day or later.';
const NOT_EATING_MESSAGE = "You're not eating this one.";
export const PLAN_CHANGED = 'Your plan changed. Check it and try again.';
const MAX_REPLACED = 10;

type ItemRow = typeof planItem.$inferSelect;

async function ownedItem(db: Db, userId: string, id: string): Promise<ItemRow> {
  checkId(id, 'Meal');
  const [row] = await db
    .select()
    .from(planItem)
    .where(and(eq(planItem.id, id), eq(planItem.userId, userId)));
  if (!row) throw new NotFoundError('Meal');
  return row;
}

async function existingLogId(db: Db, userId: string, itemId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: foodLog.id })
    .from(foodLog)
    .where(and(eq(foodLog.userId, userId), eq(foodLog.planItemId, itemId)));
  return row?.id ?? null;
}

function checkDayReached(item: ItemRow, now: Date): void {
  if (item.day > logDayFor(now)) throw new ValidationError({ form: TOO_EARLY_MESSAGE });
}

/** The owner's factor for this item, or a refusal when the owner is not among its eaters. */
async function ownerFactor(db: Db, userId: string, itemId: string): Promise<number> {
  const owner = await ensureOwnerEater(db, userId);
  const [link] = await db
    .select({ id: planItemEater.eaterId })
    .from(planItemEater)
    .where(and(eq(planItemEater.planItemId, itemId), eq(planItemEater.eaterId, owner.id)));
  if (!link) throw new ValidationError({ form: NOT_EATING_MESSAGE });
  return owner.factor;
}

async function logItem(
  db: Db,
  userId: string,
  item: ItemRow,
  portions: number,
  now: Date,
): Promise<{ logId: string }> {
  try {
    const { id } = await logRecipe(
      db,
      userId,
      { recipeId: item.recipeId, portions, day: item.day, planItemId: item.id },
      now,
    );
    return { logId: id };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const logId = await existingLogId(db, userId, item.id);
    if (!logId) throw err;
    return { logId };
  }
}

export async function confirmPlanItem(db: Db, userId: string, id: string, now: Date): Promise<{ logId: string }> {
  const item = await ownedItem(db, userId, id);
  const existing = await existingLogId(db, userId, item.id);
  if (existing) return { logId: existing };
  const factor = await ownerFactor(db, userId, item.id);
  if (item.skipped) throw new ValidationError({ form: UNDO_SKIP_MESSAGE });
  checkDayReached(item, now);
  return logItem(db, userId, item, factor, now);
}

export async function logPlanItemPortion(
  db: Db,
  userId: string,
  id: string,
  portions: number,
  now: Date,
): Promise<{ logId: string }> {
  const item = await ownedItem(db, userId, id);
  if (await existingLogId(db, userId, item.id)) throw new ValidationError({ form: UNDO_CONFIRM_MESSAGE });
  await ownerFactor(db, userId, item.id);
  if (item.skipped) throw new ValidationError({ form: UNDO_SKIP_MESSAGE });
  checkDayReached(item, now);
  return logItem(db, userId, item, portions, now);
}

export async function skipPlanItem(db: Db, userId: string, id: string, now: Date): Promise<void> {
  const item = await ownedItem(db, userId, id);
  if (await existingLogId(db, userId, item.id)) throw new ValidationError({ form: UNDO_CONFIRM_MESSAGE });
  checkDayReached(item, now);
  await db
    .update(planItem)
    .set({ skipped: true, updatedAt: new Date() })
    .where(and(eq(planItem.id, item.id), eq(planItem.userId, userId)));
}

export async function unskipPlanItem(db: Db, userId: string, id: string): Promise<void> {
  const item = await ownedItem(db, userId, id);
  await db
    .update(planItem)
    .set({ skipped: false, updatedAt: new Date() })
    .where(and(eq(planItem.id, item.id), eq(planItem.userId, userId)));
}

export async function undoConfirm(db: Db, userId: string, id: string): Promise<void> {
  const item = await ownedItem(db, userId, id);
  await db.delete(foodLog).where(and(eq(foodLog.userId, userId), eq(foodLog.planItemId, item.id)));
}

/**
 * Takes the owner off planned meals they are eating elsewhere. Runs inside the caller's
 * transaction and locks the meals first, in id order, so a confirm or skip cannot slip in
 * between the checks and the change. A meal only the owner eats is skipped; a shared one keeps
 * its other eaters, so their food stays on the shopping list. Any meal that is not still
 * planned for the owner on `day` refuses the whole call before anything is written.
 */
export async function replacePlanItems(tx: Db, userId: string, ids: string[], day: Day): Promise<void> {
  if (!Array.isArray(ids)) throw new ValidationError({ form: PLAN_CHANGED });
  const unique = [...new Set(ids)];
  if (unique.length > MAX_REPLACED) throw new ValidationError({ form: PLAN_CHANGED });
  // A malformed id is a meal the page no longer has right, so it reads as a changed plan.
  if (unique.some((id) => !z.uuid().safeParse(id).success)) throw new ValidationError({ form: PLAN_CHANGED });
  if (unique.length === 0) return;
  unique.sort();

  const rows = await tx
    .select()
    .from(planItem)
    .where(and(eq(planItem.userId, userId), inArray(planItem.id, unique)))
    .orderBy(asc(planItem.id))
    .for('update');
  if (rows.length !== unique.length || rows.some((r) => r.day !== day || r.skipped)) {
    throw new ValidationError({ form: PLAN_CHANGED });
  }
  const logged = await tx
    .select({ id: foodLog.id })
    .from(foodLog)
    .where(and(eq(foodLog.userId, userId), inArray(foodLog.planItemId, unique)));
  if (logged.length > 0) throw new ValidationError({ form: PLAN_CHANGED });

  const owner = await ensureOwnerEater(tx, userId);
  const links = await tx
    .select({ planItemId: planItemEater.planItemId, eaterId: planItemEater.eaterId })
    .from(planItemEater)
    .where(inArray(planItemEater.planItemId, unique));
  const eaters = (id: string) => links.filter((l) => l.planItemId === id);
  if (unique.some((id) => !eaters(id).some((l) => l.eaterId === owner.id))) {
    throw new ValidationError({ form: PLAN_CHANGED });
  }

  const at = new Date();
  for (const id of unique) {
    if (eaters(id).length === 1) {
      await tx
        .update(planItem)
        .set({ skipped: true, updatedAt: at })
        .where(and(eq(planItem.id, id), eq(planItem.userId, userId)));
    } else {
      await tx
        .delete(planItemEater)
        .where(and(eq(planItemEater.planItemId, id), eq(planItemEater.eaterId, owner.id)));
      await tx.update(planItem).set({ updatedAt: at }).where(and(eq(planItem.id, id), eq(planItem.userId, userId)));
    }
  }
}

/**
 * Undoes `replacePlanItems` for one meal: puts the owner back on a shared meal they were taken
 * off, or un-skips a meal only the owner eats. Runs inside the caller's transaction.
 */
export async function restoreReplacedPlanItem(tx: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Meal');
  const [row] = await tx
    .select()
    .from(planItem)
    .where(and(eq(planItem.id, id), eq(planItem.userId, userId)))
    .for('update');
  if (!row) return;
  const owner = await ensureOwnerEater(tx, userId);
  const [link] = await tx
    .select({ id: planItemEater.eaterId })
    .from(planItemEater)
    .where(and(eq(planItemEater.planItemId, id), eq(planItemEater.eaterId, owner.id)));
  const at = new Date();
  if (!link) {
    await tx.insert(planItemEater).values({ planItemId: id, eaterId: owner.id });
    await tx.update(planItem).set({ updatedAt: at }).where(and(eq(planItem.id, id), eq(planItem.userId, userId)));
  } else if (row.skipped) {
    await tx
      .update(planItem)
      .set({ skipped: false, updatedAt: at })
      .where(and(eq(planItem.id, id), eq(planItem.userId, userId)));
  }
}
