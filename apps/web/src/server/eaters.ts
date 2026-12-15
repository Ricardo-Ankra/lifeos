import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { eater, planItem, planItemEater } from '@/db/schema';
import { NotFoundError, ValidationError } from './errors';
import { checkId } from './schemas';

export type EaterView = { id: string; name: string; factor: number; isOwner: boolean };

const OWNER_NAME = 'You';
const MAX_NAME = 40;
const MAX_EATERS = 10;
const NAME_MESSAGE = `Enter a name, up to ${MAX_NAME} characters.`;
const FACTOR_MESSAGE = 'Choose a portion from 0.1 to 3.0.';

type EaterRow = typeof eater.$inferSelect;

const viewOf = (r: EaterRow): EaterView => ({ id: r.id, name: r.name, factor: r.portionFactor, isOwner: r.isOwner });

function checkFactor(factor: unknown): number {
  const tenths = typeof factor === 'number' ? factor * 10 : NaN;
  if (!(Number.isFinite(tenths) && Math.abs(tenths - Math.round(tenths)) < 1e-9 && Math.round(tenths) >= 1 && Math.round(tenths) <= 30)) {
    throw new ValidationError({ factor: FACTOR_MESSAGE });
  }
  return Math.round(tenths) / 10;
}

function checkName(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed.length === 0 || trimmed.length > MAX_NAME) throw new ValidationError({ name: NAME_MESSAGE });
  return trimmed;
}

const isUniqueViolation = (err: unknown): boolean => {
  const cause: unknown = err instanceof Error ? err.cause : null;
  return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '23505';
};

/** The owner's own eater, `You` at 1.0, created on first use. Safe to call concurrently. */
export async function ensureOwnerEater(db: Db, userId: string): Promise<EaterView> {
  await db
    .insert(eater)
    .values({ userId, name: OWNER_NAME, portionFactor: 1, isOwner: true, position: 0 })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(eater)
    .where(and(eq(eater.userId, userId), eq(eater.isOwner, true)));
  return viewOf(row);
}

async function ownedEater(db: Db, userId: string, id: string): Promise<EaterRow> {
  checkId(id, 'Person');
  const [row] = await db
    .select()
    .from(eater)
    .where(and(eq(eater.id, id), eq(eater.userId, userId)));
  if (!row) throw new NotFoundError('Person');
  return row;
}

async function nameTaken(db: Db, userId: string, name: string, exceptId?: string): Promise<boolean> {
  const rows = await db
    .select({ id: eater.id })
    .from(eater)
    .where(and(eq(eater.userId, userId), sql`lower(${eater.name}) = lower(${name})`));
  return rows.some((r) => r.id !== exceptId);
}

const DUPLICATE_MESSAGE = 'You already have someone with that name.';

export async function listEaters(db: Db, userId: string): Promise<EaterView[]> {
  await ensureOwnerEater(db, userId);
  const rows = await db
    .select()
    .from(eater)
    .where(eq(eater.userId, userId))
    .orderBy(asc(eater.position), asc(eater.createdAt));
  return rows.map(viewOf);
}

export async function addEater(db: Db, userId: string, input: { name: string; factor: number }): Promise<EaterView> {
  const fields: Record<string, string> = {};
  let name = '';
  let factor = 0;
  try {
    name = checkName(input.name);
  } catch {
    fields.name = NAME_MESSAGE;
  }
  try {
    factor = checkFactor(input.factor);
  } catch {
    fields.factor = FACTOR_MESSAGE;
  }
  if (Object.keys(fields).length > 0) throw new ValidationError(fields);
  const existing = await listEaters(db, userId);
  if (existing.length >= MAX_EATERS) throw new ValidationError({ form: `You can have up to ${MAX_EATERS} people.` });
  if (await nameTaken(db, userId, name)) throw new ValidationError({ name: DUPLICATE_MESSAGE });
  const [{ top }] = await db
    .select({ top: sql<number>`coalesce(max(${eater.position}), 0)::int` })
    .from(eater)
    .where(eq(eater.userId, userId));
  try {
    const [row] = await db
      .insert(eater)
      .values({ userId, name, portionFactor: factor, isOwner: false, position: top + 1 })
      .returning();
    return viewOf(row);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ValidationError({ name: DUPLICATE_MESSAGE });
    throw err;
  }
}

/** The owner's name stays `You`; any `name` sent for them is ignored. */
export async function updateEater(
  db: Db,
  userId: string,
  id: string,
  input: { name?: string; factor: number },
): Promise<void> {
  const row = await ownedEater(db, userId, id);
  const factor = checkFactor(input.factor);
  const set: Partial<typeof eater.$inferInsert> = { portionFactor: factor };
  if (!row.isOwner && input.name !== undefined) {
    const name = checkName(input.name);
    if (await nameTaken(db, userId, name, row.id)) throw new ValidationError({ name: DUPLICATE_MESSAGE });
    set.name = name;
  }
  try {
    await db
      .update(eater)
      .set(set)
      .where(and(eq(eater.id, row.id), eq(eater.userId, userId)));
  } catch (err) {
    if (isUniqueViolation(err)) throw new ValidationError({ name: DUPLICATE_MESSAGE });
    throw err;
  }
}

/** Plan items this person eats, and how many of those have nobody else and would be removed. */
export async function eaterDeleteImpact(
  db: Db,
  userId: string,
  id: string,
): Promise<{ planItems: number; removed: number }> {
  const row = await ownedEater(db, userId, id);
  const items = await db
    .select({ id: planItemEater.planItemId })
    .from(planItemEater)
    .innerJoin(planItem, eq(planItem.id, planItemEater.planItemId))
    .where(and(eq(planItemEater.eaterId, row.id), eq(planItem.userId, userId)));
  if (items.length === 0) return { planItems: 0, removed: 0 };
  const ids = items.map((i) => i.id);
  const others = await db
    .select({ id: planItemEater.planItemId })
    .from(planItemEater)
    .where(and(inArray(planItemEater.planItemId, ids), sql`${planItemEater.eaterId} <> ${row.id}`));
  const shared = new Set(others.map((o) => o.id));
  return { planItems: ids.length, removed: ids.filter((i) => !shared.has(i)).length };
}

export async function deleteEater(db: Db, userId: string, id: string): Promise<void> {
  const row = await ownedEater(db, userId, id);
  if (row.isOwner) throw new ValidationError({ form: "You can't remove yourself." });
  await db.transaction(async (tx) => {
    const mine = await tx
      .select({ id: planItemEater.planItemId })
      .from(planItemEater)
      .where(eq(planItemEater.eaterId, row.id));
    await tx.delete(eater).where(and(eq(eater.id, row.id), eq(eater.userId, userId)));
    const ids = mine.map((m) => m.id);
    if (ids.length > 0) {
      const stillEating = await tx
        .select({ id: planItemEater.planItemId })
        .from(planItemEater)
        .where(inArray(planItemEater.planItemId, ids));
      const keep = new Set(stillEating.map((s) => s.id));
      const orphaned = ids.filter((i) => !keep.has(i));
      if (orphaned.length > 0) {
        await tx.delete(planItem).where(and(eq(planItem.userId, userId), inArray(planItem.id, orphaned)));
      }
    }
  });
}
