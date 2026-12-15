import { afterEach, describe, expect, it } from 'vitest';
import { closeTestDbs } from '@/db/test-db';
import { eater, planItem, planItemEater, recipe } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { addEater, deleteEater, eaterDeleteImpact, listEaters, updateEater } from './eaters';
import { ValidationError } from './errors';
import { setup } from './test-helpers';

afterEach(closeTestDbs);

describe('eaters', () => {
  it('creates the owner once', async () => {
    const { db, userId } = await setup();
    const [a, b] = await Promise.all([listEaters(db, userId), listEaters(db, userId)]);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0]).toMatchObject({ name: 'You', factor: 1, isOwner: true });
    expect(await db.select().from(eater).where(eq(eater.userId, userId))).toHaveLength(1);
  });

  it('adds, renames and refactors an eater', async () => {
    const { db, userId } = await setup();
    const sam = await addEater(db, userId, { name: ' Sam ', factor: 0.8 });
    expect(sam).toMatchObject({ name: 'Sam', factor: 0.8, isOwner: false });
    await updateEater(db, userId, sam.id, { name: 'Samantha', factor: 0.7 });
    const owner = (await listEaters(db, userId))[0];
    await updateEater(db, userId, owner.id, { name: 'Me', factor: 1.2 });
    expect(await listEaters(db, userId)).toEqual([
      { id: owner.id, name: 'You', factor: 1.2, isOwner: true },
      { id: sam.id, name: 'Samantha', factor: 0.7, isOwner: false },
    ]);
    await expect(addEater(db, userId, { name: 'samantha', factor: 1 })).rejects.toMatchObject({
      fields: { name: 'You already have someone with that name.' },
    });
  });

  it('rejects factor 0.05, 3.1 and 0.25 and an empty or 41-character name', async () => {
    const { db, userId } = await setup();
    for (const factor of [0.05, 3.1, 0.25]) {
      await expect(addEater(db, userId, { name: 'Sam', factor })).rejects.toMatchObject({
        fields: { factor: 'Choose a portion from 0.1 to 3.0.' },
      });
    }
    for (const name of ['', '   ', 'x'.repeat(41)]) {
      await expect(addEater(db, userId, { name, factor: 1 })).rejects.toMatchObject({
        fields: { name: 'Enter a name, up to 40 characters.' },
      });
    }
    await expect(addEater(db, userId, { name: 'x'.repeat(40), factor: 3 })).resolves.toBeDefined();
  });

  it('refuses an eleventh person', async () => {
    const { db, userId } = await setup();
    for (let i = 1; i <= 9; i++) await addEater(db, userId, { name: `P${i}`, factor: 1 });
    await expect(addEater(db, userId, { name: 'P10', factor: 1 })).rejects.toMatchObject({
      fields: { form: 'You can have up to 10 people.' },
    });
  });

  it('refuses deleting the owner', async () => {
    const { db, userId } = await setup();
    const [owner] = await listEaters(db, userId);
    const err = await deleteEater(db, userId, owner.id).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual({ form: "You can't remove yourself." });
  });

  it('deleting the only eater of a meal removes that meal and keeps shared ones', async () => {
    const { db, userId } = await setup();
    const [owner] = await listEaters(db, userId);
    const sam = await addEater(db, userId, { name: 'Sam', factor: 1 });
    const [r] = await db
      .insert(recipe)
      .values({ userId, name: 'R', portions: 1, ingredientText: '' })
      .returning({ id: recipe.id });
    const mk = async (eaterIds: string[], position: number) => {
      const [p] = await db
        .insert(planItem)
        .values({ userId, day: '2026-12-15', slot: 'dinner', recipeId: r.id, position })
        .returning({ id: planItem.id });
      await db.insert(planItemEater).values(eaterIds.map((eaterId) => ({ planItemId: p.id, eaterId })));
      return p.id;
    };
    const soloId = await mk([sam.id], 0);
    const sharedId = await mk([sam.id, owner.id], 1);
    expect(await eaterDeleteImpact(db, userId, sam.id)).toEqual({ planItems: 2, removed: 1 });
    await deleteEater(db, userId, sam.id);
    const left = await db.select({ id: planItem.id }).from(planItem);
    expect(left.map((l) => l.id)).toEqual([sharedId]);
    expect(left.map((l) => l.id)).not.toContain(soloId);
    expect(await db.select().from(planItemEater)).toEqual([{ planItemId: sharedId, eaterId: owner.id }]);
  });
});
