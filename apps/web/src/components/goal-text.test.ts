import { describe, expect, it } from 'vitest';
import type { GoalVersion } from '@/domain/goal';
import { planFatLoss, type GoalContext } from '@/domain/goal-plan';
import { goalSummary, optionText, weeksAway } from './goal-text';

const goal = (over: Partial<GoalVersion>): GoalVersion => ({
  kind: 'fat_loss',
  startDay: '2026-12-27',
  originDay: null,
  originWeightKg: null,
  targetWeightKg: null,
  targetDay: null,
  paceKind: 'fixed',
  paceValue: 1,
  ...over,
});

describe('goalSummary', () => {
  it.each([
    [null, 'No goal set yet.'],
    [goal({}), 'Fat loss, 1 kg a week. No target weight yet.'],
    [
      goal({ paceKind: 'percent', paceValue: 0.7, targetWeightKg: 72, targetDay: '2027-04-11' }),
      'Fat loss to 72 kg by 11 Apr 2027, 0.7% of your weight a week.',
    ],
    [
      goal({ paceValue: 0.5, targetWeightKg: 72.5, targetDay: '2027-02-21' }),
      'Fat loss to 72.5 kg by 21 Feb 2027, 0.5 kg a week.',
    ],
    [
      goal({ paceValue: 8 / (57 / 7), targetWeightKg: 72, targetDay: '2027-02-22' }),
      'Fat loss to 72 kg by 22 Feb 2027, 0.98 kg a week.',
    ],
  ])('%#', (g, text) => {
    expect(goalSummary(g)).toBe(text);
  });
});

describe('optionText', () => {
  const ctx: GoalContext = {
    today: '2026-12-27', weightKg: 80, heightCm: 180, baselineKcal: 2106, minimumKcal: 1755,
    typed: { proteinG: null, fatG: null, carbsG: null },
  };
  const plan = (targetWeightKg = 72, targetDay = '2027-02-21', over: Partial<GoalContext> = {}) =>
    planFatLoss({ ...ctx, ...over }, { targetWeightKg, targetDay });

  it('puts the owner’s own date in words', () => {
    expect(optionText(plan().own!, 'kcal')).toEqual({
      pace: '1 kg a week',
      by: 'There by 21 Feb 2027',
      deficit: '1,100 kcal a day',
      food: '350 kcal',
      exercise: '750 kcal',
      weekly: '5,240 kcal a week',
      eat: '1,760 kcal a day',
      macros: 'Protein 160 g, fat 64 g, carbs 135 g',
      warning: 'Faster than 1% of your weight a week. More of the loss may be muscle.',
    });
  });

  it('puts the recommended plan in words', () => {
    expect(optionText(plan().recommended!, 'kcal')).toMatchObject({
      pace: '0.7% a week, 0.56 kg at first',
      by: 'There by 11 Apr 2027',
      deficit: '620 kcal a day',
      food: '350 kcal',
      exercise: '270 kcal',
      weekly: '1,860 kcal a week',
      warning: 'Over 500 kcal a day, so strength training and protein matter more.',
    });
  });

  it('shows kJ, the 500 in the warning too', () => {
    const text = optionText(plan().recommended!, 'kj');
    expect(text.eat).toBe('7,340 kJ a day');
    expect(text.warning).toBe('Over 2,090 kJ a day, so strength training and protein matter more.');
  });

  it('asks for no exercise when food covers the deficit', () => {
    expect(optionText(plan(76, '2027-04-18').own!, 'kcal')).toMatchObject({
      deficit: '280 kcal a day', food: '280 kcal', exercise: '0 kcal', weekly: 'None needed', warning: null,
    });
  });

  it('shows all the exercise when the minimum is above the burn', () => {
    expect(optionText(plan(72, '2027-02-21', { minimumKcal: 2206 }).recommended!, 'kcal')).toMatchObject({
      deficit: '620 kcal a day', food: '0 kcal', exercise: '720 kcal',
    });
  });
});

describe('weeksAway', () => {
  it('counts whole weeks, and says about for the rest', () => {
    expect(weeksAway('2026-12-27', '2027-02-21')).toBe('8 weeks from today');
    expect(weeksAway('2026-12-27', '2027-02-23')).toBe('About 8 weeks from today');
    expect(weeksAway('2026-12-27', '2027-01-03')).toBe('1 week from today');
    expect(weeksAway('2026-12-27', '2026-12-31')).toBe('4 days from today');
  });
});
