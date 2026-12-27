import { expect, it } from 'vitest';
import type { Day } from './dates';
import { planFatLoss, type GoalContext } from './goal-plan';

// The worked example in the design: male, 35, 180 cm, 80 kg, no body fat reading.
const ctx: GoalContext = {
  today: '2026-12-27', weightKg: 80, heightCm: 180, baselineKcal: 2106, minimumKcal: 1755,
  typed: { proteinG: null, fatG: null, carbsG: null },
};
const plan = (targetWeightKg: number | null, targetDay: Day | null, o: Partial<GoalContext> = {}) =>
  planFatLoss({ ...ctx, ...o }, { targetWeightKg, targetDay });

it('gives both plans for 80 to 72 kg in 8 weeks', () => {
  const { recommended, own, targetError, dateError } = plan(72, '2027-02-21');
  expect([targetError, dateError]).toEqual([null, null]);
  expect(recommended).toMatchObject({ finishDay: '2027-04-11', atMinimum: true, warning: 'over-500' });
  expect(recommended!.deficitKcal).toBeCloseTo(616, 6);
  expect(recommended!.fromFoodKcal).toBeCloseTo(351, 6);
  expect(recommended!.fromExerciseKcal).toBeCloseTo(265, 6);
  expect(own).toMatchObject({ paceKind: 'fixed', finishDay: '2027-02-21', atMinimum: true, warning: 'over-1-percent' });
  expect(own!.paceValue).toBeCloseTo(1, 10);
  expect(own!.fromExerciseKcal).toBeCloseTo(749, 6);
  for (const o of [recommended!, own!]) {
    expect(o.eatKcal).toBe(1755);
    expect(o.macros).toEqual({ proteinG: 160, fatG: 64, carbsG: 135 });
  }
});

it('needs no exercise when food alone covers the deficit', () => {
  const { own } = plan(76, '2027-04-18'); // 4 kg in 16 weeks: 0.25 kg, 275 kcal a day
  expect(own).toMatchObject({ atMinimum: false, warning: null });
  expect(own!.eatKcal).toBeCloseTo(1831, 6);
  expect(own!.fromExerciseKcal).toBeCloseTo(0, 6);
});

it('counts a minimum above the burn as exercise to make up', () => {
  const { recommended } = plan(72, null, { minimumKcal: 2206 });
  expect(recommended).toMatchObject({ eatKcal: 2206, fromFoodKcal: 0 });
  expect(recommended!.fromExerciseKcal).toBeCloseTo(716, 6);
});

it('keeps typed macros', () => {
  expect(plan(72, null, { typed: { proteinG: 180, fatG: null, carbsG: null } }).recommended!.macros.proteinG).toBe(180);
});

it('limits the target weight', () => {
  expect(plan(79.6, null).targetError).toBe('Choose a target at least 0.5 kg below your weight now (80 kg).');
  expect(plan(79.5, null).targetError).toBeNull();
  expect(plan(59.9, null).targetError).toBe('The lowest healthy target for your height is 60 kg.');
  expect(plan(60, null).targetError).toBeNull();
  expect(plan(Number.NaN, null).targetError).toBe('Enter a target weight in kg.');
  expect(plan(59.9, '2027-02-21')).toMatchObject({ recommended: null, own: null });
});

it('limits the date and offers the nearest one allowed', () => {
  expect(plan(72, '2027-02-20')).toMatchObject({
    own: null,
    dateError: { text: 'That needs more than 1 kg a week. The earliest date is 21 Feb 2027.', offer: '2027-02-21' },
  });
  expect(plan(72, '2027-08-09').dateError).toEqual({
    text: 'That is slower than 0.25 kg a week. The latest date is 8 Aug 2027.', offer: '2027-08-08',
  });
  expect(plan(72, '2027-08-08').dateError).toBeNull();
  expect(plan(72, '2026-12-27').dateError?.offer).toBe('2027-02-21');
  expect(plan(72, '2027-02-20').recommended).not.toBeNull();
});

it('shows nothing and no error while the boxes are empty', () => {
  expect(plan(null, null)).toEqual({ targetError: null, dateError: null, recommended: null, own: null });
  expect(plan(72, null)).toMatchObject({ dateError: null, own: null });
});
