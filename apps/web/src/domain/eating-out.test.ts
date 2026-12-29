import { describe, expect, it } from 'vitest';
import type { PlanStatus } from './plan';
import type { Slot } from './forecast';
import {
  dishEffect,
  effectText,
  leftToday,
  mainsAhead,
  mealRoom,
  minimumGap,
  minimumText,
  pickDishes,
  replaceable,
  roomText,
  startMeal,
  type DishView,
  type EatOutDay,
  type PlannedMeal,
} from './eating-out';

const dish = (name: string, kcal: number, proteinG: number, over: Partial<DishView> = {}): DishView => ({
  id: name, name, comesWith: null, type: 'main', figure: { kcal, proteinG, carbsG: 0, fatG: 0, fibreG: null }, basis: 'estimate',
  rejectedKcal: null, sourceUrl: null, hidden: false, addedByOwner: false, ...over,
});
const MENU = [
  dish('Salad', 360, 35, { type: 'light' }), dish('Chicken', 520, 48), dish('Ribs', 1200, 70),
  dish('King burger', 1150, 48), dish('Burger', 900, 35), dish('Chips', 380, 5, { type: 'side' }),
];
const day = (over: Partial<EatOutDay> = {}): EatOutDay => ({
  kind: 'fat_loss', day: '2026-12-16', dailyTargetKcal: 2000, minimumKcal: 1500, loggedKcal: 400, planned: [], startMeal: 'lunch', mainsAhead: ['lunch', 'dinner'], ...over,
});
const meal = (id: string, slot: Slot, kcal: number, status: PlanStatus = 'planned'): PlannedMeal => ({ id, slot, name: id, kcal, status });
/** A Johannesburg local time on 16 Dec 2026 (UTC+2). */
const at = (hhmm: string, date = '2026-12-16') => new Date(`${date}T${hhmm}:00+02:00`);

describe('pickDishes', () => {
  it('ranks what fits by protein per kcal', () => {
    const { picks, noneFit } = pickDishes(MENU, 2000);
    expect(picks.map((d) => d.name)).toEqual(['Salad', 'Chicken', 'Ribs']);
    expect(noneFit).toBe(false);
  });
  it('fills up with the lightest when fewer than three fit', () => {
    expect(pickDishes(MENU, 700).picks.map((d) => d.name)).toEqual(['Salad', 'Chicken', 'Burger']);
  });
  it('a day already over still offers the lightest', () => {
    const { picks, noneFit } = pickDishes(MENU, -300);
    expect(picks.map((d) => d.name)).toEqual(['Salad', 'Chicken', 'Burger']);
    expect(noneFit).toBe(true);
    expect(dishEffect(-100, 500, 0)).toEqual({ kind: 'more-over', kcal: 500, weekKcal: 500 });
  });
  it('never picks hidden dishes, sides, desserts or drinks', () => {
    const menu = [
      dish('Hidden', 300, 60, { hidden: true }), dish('Side', 100, 20, { type: 'side' }),
      dish('Cake', 200, 10, { type: 'dessert' }), dish('Cola', 150, 0, { type: 'drink' }), dish('Steak', 600, 50),
    ];
    expect(pickDishes(menu, 2000).picks.map((d) => d.name)).toEqual(['Steak']);
  });
  it('breaks a protein per kcal tie toward the lower energy', () => {
    const menu = [dish('Big', 800, 80), dish('Small', 400, 40)];
    expect(pickDishes(menu, 2000).picks.map((d) => d.name)).toEqual(['Small', 'Big']);
  });
  it('returns nothing when there are no mains or light meals', () => {
    expect(pickDishes([dish('Chips', 380, 5, { type: 'side' })], 2000)).toEqual({ picks: [], noneFit: false });
  });
});

describe('mealRoom and leftToday', () => {
  it('holds back dinner when none is planned', () => {
    expect(mealRoom(day(), 'lunch', [])).toEqual({ kcal: 900, laterMeals: ['dinner'] });
  });
  it('a planned dinner is counted once, at its own figure', () => {
    const d = day({ planned: [meal('stew', 'dinner', 600)] });
    expect(leftToday(d, [])).toBe(1000);
    expect(mealRoom(d, 'lunch', [])).toEqual({ kcal: 1000, laterMeals: ['dinner'] });
  });
  it('a skipped dinner holds its share, and a confirmed one is already logged', () => {
    expect(mealRoom(day({ planned: [meal('stew', 'dinner', 600, 'skipped')] }), 'lunch', []).kcal).toBe(900);
    expect(mealRoom(day({ planned: [meal('stew', 'dinner', 600, 'confirmed')] }), 'lunch', [])).toEqual({ kcal: 1600, laterMeals: [] });
  });
  it('a replaced meal is not counted', () => {
    expect(leftToday(day({ planned: [meal('wrap', 'lunch', 500)] }), ['wrap'])).toBe(1600);
  });
  it('breakfast with nothing planned holds 65% of the target', () => {
    expect(mealRoom(day({ loggedKcal: 0 }), 'breakfast', [])).toEqual({ kcal: 700, laterMeals: ['lunch', 'dinner'] });
  });
  it('a snack holds back only the main meals still ahead', () => {
    expect(mealRoom(day({ loggedKcal: 0, mainsAhead: ['lunch', 'dinner'] }), 'snack', []).kcal).toBe(700);
    expect(mealRoom(day({ loggedKcal: 0, mainsAhead: ['dinner'] }), 'snack', [])).toEqual({ kcal: 1300, laterMeals: ['dinner'] });
    expect(mealRoom(day({ loggedKcal: 0, mainsAhead: [] }), 'snack', [])).toEqual({ kcal: 2000, laterMeals: [] });
  });
  it('takes whatever daily figure it is given, so Eating out follows the goal intake', () => {
    expect(leftToday(day({ dailyTargetKcal: 1700, loggedKcal: 400 }), [])).toBe(1300);
    expect(mealRoom(day({ dailyTargetKcal: 1700, loggedKcal: 0, mainsAhead: [] }), 'snack', [])).toEqual({ kcal: 1700, laterMeals: [] });
    expect(mealRoom(day({ dailyTargetKcal: 2300, loggedKcal: 0, mainsAhead: [] }), 'snack', [])).toEqual({ kcal: 2300, laterMeals: [] });
  });
  it('lists replaceable meals in the slot', () => {
    const d = day({ planned: [meal('a', 'lunch', 500), meal('b', 'lunch', 100, 'skipped'), meal('c', 'dinner', 600)] });
    expect(replaceable(d, 'lunch').map((m) => m.id)).toEqual(['a']);
  });
});

describe('startMeal and mainsAhead', () => {
  it('picks the meal for the time of day', () => {
    expect(startMeal(at('10:29'))).toBe('breakfast');
    expect(startMeal(at('10:30'))).toBe('lunch');
    expect(startMeal(at('15:59'))).toBe('lunch');
    expect(startMeal(at('16:00'))).toBe('dinner');
    expect(startMeal(at('01:00', '2026-12-17'))).toBe('dinner');
  });
  it('lists main meals whose time has not passed', () => {
    expect(mainsAhead(at('13:59'))).toEqual(['lunch', 'dinner']);
    expect(mainsAhead(at('14:00'))).toEqual(['dinner']);
    expect(mainsAhead(at('20:00'))).toEqual([]);
    expect(mainsAhead(at('01:00', '2026-12-17'))).toEqual([]);
  });
});

describe('effect on the day', () => {
  it('says what a dish does', () => {
    expect(effectText(dishEffect(1340, 520, 0), 'kcal', 'fat_loss')).toBe('820 left today after this');
    expect(effectText(dishEffect(1340, 1600, 0), 'kcal', 'fat_loss')).toBe('260 over today, which sets the week back by 260');
    expect(effectText(dishEffect(-100, 500, 0), 'kcal', 'fat_loss')).toBe('Another 500 over today, which sets the week back by 500');
    expect(roomText({ kcal: 703, laterMeals: ['dinner'] }, 'lunch', 'kcal')).toBe('About 700 kcal for lunch, leaving room for dinner');
    expect(roomText({ kcal: -20, laterMeals: [] }, 'dinner', 'kcal')).toBeNull();
  });
  it('classifies the boundary and rounds', () => {
    expect(dishEffect(500, 500, 0)).toEqual({ kind: 'left', kcal: 0 });
    expect(dishEffect(0, 100, 0)).toEqual({ kind: 'over', kcal: 100, weekKcal: 100 });
    expect(dishEffect(100.4, 50.2, 0)).toEqual({ kind: 'left', kcal: 50 });
  });
  it('says nothing when the room rounds to nothing', () => {
    expect(roomText({ kcal: 4, laterMeals: [] }, 'dinner', 'kcal')).toBeNull();
    expect(roomText({ kcal: 4.9, laterMeals: ['dinner'] }, 'lunch', 'kcal')).toBeNull();
    expect(roomText({ kcal: 5, laterMeals: [] }, 'dinner', 'kcal')).toBe('About 10 kcal for dinner');
    expect(roomText({ kcal: 1, laterMeals: [] }, 'dinner', 'kj')).toBeNull();
    expect(roomText({ kcal: 2, laterMeals: [] }, 'dinner', 'kj')).toBe('About 10 kJ for dinner');
  });
  it('leaves off "leaving room for" when nothing is later', () => {
    expect(roomText({ kcal: 1300, laterMeals: [] }, 'dinner', 'kcal')).toBe('About 1,300 kcal for dinner');
  });
  it('shows kJ without a unit name in effect text', () => {
    expect(effectText(dishEffect(1340, 520, 0), 'kj', 'fat_loss')).toBe('3,431 left today after this');
    expect(roomText({ kcal: 703, laterMeals: ['dinner'] }, 'lunch', 'kj')).toBe('About 2,940 kJ for lunch, leaving room for dinner');
  });
});

describe('effect on the day when the goal intake is below the minimum', () => {
  // The spec example: goal intake 1,680, minimum 1,855, so the minimum sits 175 above the goal.
  const GAP = 175;
  it('a dish that leaves room still says what is left', () => {
    expect(effectText(dishEffect(400, 300, GAP), 'kcal', 'fat_loss')).toBe('100 left today after this');
  });
  it('a dish past the goal but within the minimum leaves the week alone', () => {
    expect(dishEffect(400, 520, GAP)).toEqual({ kind: 'within-minimum', kcal: 120 });
    expect(effectText(dishEffect(400, 520, GAP), 'kcal', 'fat_loss')).toBe('120 over today’s goal, still within your minimum');
    // Up to the minimum exactly.
    expect(effectText(dishEffect(400, 575, GAP), 'kcal', 'fat_loss')).toBe('175 over today’s goal, still within your minimum');
  });
  it('a day already over the goal counts the whole way past it while within the minimum', () => {
    expect(effectText(dishEffect(-70, 100, GAP), 'kcal', 'fat_loss')).toBe('170 over today’s goal, still within your minimum');
  });
  it('sets the week back only by the part past the minimum', () => {
    expect(dishEffect(400, 700, GAP)).toEqual({ kind: 'over', kcal: 300, weekKcal: 125 });
    expect(effectText(dishEffect(400, 700, GAP), 'kcal', 'fat_loss')).toBe('300 over today, which sets the week back by 125');
    expect(effectText(dishEffect(-70, 500, GAP), 'kcal', 'fat_loss')).toBe('Another 500 over today, which sets the week back by 395');
  });
  it('a day already past the minimum sets the week back by the whole dish', () => {
    expect(effectText(dishEffect(-300, 500, GAP), 'kcal', 'fat_loss')).toBe('Another 500 over today, which sets the week back by 500');
  });
  it('gives both figures in kJ for a kJ owner', () => {
    // 120 kcal = 502.1 kJ; 300 kcal = 1,255.2 kJ; 125 kcal = 523 kJ.
    expect(effectText(dishEffect(400, 520, GAP), 'kj', 'fat_loss')).toBe('502 over today’s goal, still within your minimum');
    expect(effectText(dishEffect(400, 700, GAP), 'kj', 'fat_loss')).toBe('1,255 over today, which sets the week back by 523');
  });
  it('a goal intake at or above the minimum has no gap', () => {
    expect(minimumGap(day({ dailyTargetKcal: 1680, minimumKcal: 1855 }))).toBe(175);
    expect(minimumGap(day({ dailyTargetKcal: 2000, minimumKcal: 1500 }))).toBe(0);
    expect(minimumGap(day({ dailyTargetKcal: 1855, minimumKcal: 1855 }))).toBe(0);
  });
});

it('says only what a dish does to today when the week does not make up for it', () => {
  expect(effectText(dishEffect(400, 520, 0), 'kcal', 'maintenance')).toBe('120 over today’s target');
  expect(effectText(dishEffect(-70, 500, 0), 'kcal', 'muscle_gain')).toBe('Another 500 over today’s target');
  expect(effectText(dishEffect(400, 300, 0), 'kcal', 'maintenance')).toBe('100 left today after this');
});

describe('minimumText', () => {
  it('names the minimum, rounded to 10, only when the goal intake is below it', () => {
    expect(minimumText(day({ dailyTargetKcal: 1680, minimumKcal: 1855 }), 'kcal')).toBe('Your minimum is 1,860 kcal.');
    // 1,855 kcal = 7,761.3 kJ.
    expect(minimumText(day({ dailyTargetKcal: 1680, minimumKcal: 1855 }), 'kj')).toBe('Your minimum is 7,760 kJ.');
    expect(minimumText(day({ dailyTargetKcal: 2000, minimumKcal: 1500 }), 'kcal')).toBeNull();
    expect(minimumText(day({ dailyTargetKcal: 1855, minimumKcal: 1855 }), 'kcal')).toBeNull();
  });
});
