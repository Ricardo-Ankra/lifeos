import { afterEach, describe, expect, it } from 'vitest';
import { closeTestDbs } from '@/db/test-db';
import { mainsAhead, startMeal } from '@/domain/eating-out';
import { addEater, listEaters, updateEater } from '../eaters';
import { addFoodEntry } from '../food-log';
import { addPlanItems } from '../plan';
import { confirmPlanItem, skipPlanItem } from '../plan-log';
import { addOtherUser, addTestRecipe, setup } from '../test-helpers';
import { loadEatOutDay } from './day';

afterEach(closeTestDbs);

// Wednesday 16 Dec 2026, 12:00 in Johannesburg.
const NOW = new Date('2026-12-16T10:00:00Z');
const TODAY = '2026-12-16';

async function world() {
  const { db, userId } = await setup();
  const [owner] = await listEaters(db, userId);
  const stew = await addTestRecipe(db, userId, 'Stew', 600);
  const plan = async (day: string, slot: 'breakfast' | 'lunch' | 'dinner', eaterIds = [owner.id]) =>
    (await addPlanItems(db, userId, { recipeId: stew, slot, days: [day], eaterIds }, NOW))[0];
  return { db, userId, owner, plan };
}

describe('loadEatOutDay', () => {
  it('sums the food logged on the log day', async () => {
    const { db, userId } = await world();
    await addFoodEntry(db, userId, { name: 'Toast', value: 250, unit: 'kcal' }, NOW);
    await addFoodEntry(db, userId, { name: 'Apple', value: 418.4, unit: 'kj' }, NOW);
    await addFoodEntry(db, userId, { name: 'Yesterday', value: 900, unit: 'kcal', day: '2026-12-15' }, NOW);
    const day = await loadEatOutDay(db, userId, { kind: 'fat_loss', dailyTargetKcal: 2000, minimumKcal: 1500 }, NOW);
    expect(day.day).toBe(TODAY);
    expect(day.dailyTargetKcal).toBe(2000);
    expect(day.minimumKcal).toBe(1500);
    expect(day.loggedKcal).toBeCloseTo(350);
    expect(day.planned).toEqual([]);
  });

  it("carries each planned meal's status and the owner's own portion", async () => {
    const { db, userId, owner, plan } = await world();
    await updateEater(db, userId, owner.id, { factor: 0.5 });
    const breakfast = await plan(TODAY, 'breakfast');
    const lunch = await plan(TODAY, 'lunch');
    const dinner = await plan(TODAY, 'dinner');
    await confirmPlanItem(db, userId, breakfast, NOW);
    await skipPlanItem(db, userId, dinner, NOW);
    const day = await loadEatOutDay(db, userId, { kind: 'fat_loss', dailyTargetKcal: 2000, minimumKcal: 1500 }, NOW);
    expect(day.planned).toEqual([
      { id: breakfast, slot: 'breakfast', name: 'Stew', kcal: 300, status: 'confirmed' },
      { id: lunch, slot: 'lunch', name: 'Stew', kcal: 300, status: 'planned' },
      { id: dinner, slot: 'dinner', name: 'Stew', kcal: 300, status: 'skipped' },
    ]);
    expect(day.loggedKcal).toBe(300);
  });

  it('leaves out meals the owner does not eat and meals on other days', async () => {
    const { db, userId, owner, plan } = await world();
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    await plan(TODAY, 'lunch', [kid.id]);
    await plan('2026-12-17', 'lunch');
    const shared = await plan(TODAY, 'dinner', [owner.id, kid.id]);
    const day = await loadEatOutDay(db, userId, { kind: 'fat_loss', dailyTargetKcal: 2000, minimumKcal: 1500 }, NOW);
    expect(day.planned.map((p) => [p.id, p.kcal])).toEqual([[shared, 600]]);
  });

  it('takes the meal and the mains ahead from now, after midnight too', async () => {
    const { db, userId, plan } = await world();
    const lateNight = new Date('2026-12-16T23:30:00Z'); // 01:30 on the 17th, still the 16th's log day
    const dinner = await plan(TODAY, 'dinner');
    for (const now of [new Date('2026-12-16T05:00:00Z'), NOW, lateNight]) {
      const day = await loadEatOutDay(db, userId, { kind: 'fat_loss', dailyTargetKcal: 2000, minimumKcal: 1500 }, now);
      expect(day.startMeal).toBe(startMeal(now));
      expect(day.mainsAhead).toEqual(mainsAhead(now));
    }
    const late = await loadEatOutDay(db, userId, { kind: 'fat_loss', dailyTargetKcal: 2000, minimumKcal: 1500 }, lateNight);
    expect(late).toMatchObject({ day: TODAY, startMeal: 'dinner', mainsAhead: [] });
    expect(late.planned.map((p) => p.id)).toEqual([dinner]);
    expect((await loadEatOutDay(db, userId, { kind: 'fat_loss', dailyTargetKcal: 2000, minimumKcal: 1500 }, new Date('2026-12-16T05:00:00Z'))).startMeal).toBe('breakfast');
  });

  it("shows nothing of another owner's day", async () => {
    const { db, userId, plan } = await world();
    await plan(TODAY, 'lunch');
    await addFoodEntry(db, userId, { name: 'Toast', value: 250, unit: 'kcal' }, NOW);
    const other = await addOtherUser(db);
    const day = await loadEatOutDay(db, other, { kind: 'fat_loss', dailyTargetKcal: 1800, minimumKcal: 1500 }, NOW);
    expect(day).toMatchObject({ loggedKcal: 0, planned: [] });
  });
});
