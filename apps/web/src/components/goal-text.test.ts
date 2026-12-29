import { describe, expect, it } from 'vitest';
import type { Day } from '@/domain/dates';
import type { GoalVersion } from '@/domain/goal';
import { planFatLoss, planMaintenance, planMuscleGain, type GoalContext } from '@/domain/goal-plan';
import type { WeighIn } from '@/domain/targets';
import { burnAdjustNote, goalCardText, goalSummary, holdText, optionText, startingFiguresNote, weeksAway } from './goal-text';

const goal = (over: Partial<GoalVersion>): GoalVersion => ({
  kind: 'fat_loss',
  startDay: '2026-12-27',
  originDay: null,
  originWeightKg: null,
  targetWeightKg: null,
  targetDay: null,
  paceKind: 'fixed',
  paceValue: 1,
  burnAdjustKcal: 0,
  hiddenUntil: null,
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
    [goal({ kind: 'maintenance', paceValue: 0, targetWeightKg: 80 }), 'Maintenance, holding 80 kg.'],
    [
      goal({ kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25, targetWeightKg: 82, targetDay: '2027-03-07' }),
      'Muscle gain to 82 kg by 7 Mar 2027, 0.25% of your weight a week.',
    ],
  ])('%#', (g, text) => {
    expect(goalSummary(g)).toBe(text);
  });
});

describe('optionText', () => {
  const ctx: GoalContext = {
    today: '2026-12-27', weightKg: 80, heightCm: 180, baselineKcal: 2106, minimumKcal: 1755,
    typed: { proteinG: null, fatG: null, carbsG: null, fibreG: null },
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
      surplus: null,
      eat: '1,760 kcal a day',
      macros: 'Protein 160 g, fat 64 g, carbs 135 g, fibre 25 g',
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

  it('gives a gain its surplus, and no warning', () => {
    const gain = planMuscleGain(ctx, { targetWeightKg: 82, targetDay: '2027-02-21' });
    expect(optionText(gain.recommended!, 'kcal')).toMatchObject({
      pace: '0.25% a week, 0.2 kg at first', by: 'There by 7 Mar 2027', surplus: '220 kcal a day',
      eat: '2,330 kcal a day', macros: 'Protein 144 g, fat 64 g, carbs 294 g, fibre 33 g', warning: null,
    });
    expect(optionText(gain.own!, 'kcal')).toMatchObject({ pace: '0.25 kg a week', surplus: '280 kcal a day', warning: null });
  });

  it('puts holding a weight in words', () => {
    expect(holdText(planMaintenance(ctx, 80).hold!, 'kcal')).toEqual({
      burn: '2,110 kcal a day', eat: '2,110 kcal a day', macros: 'Protein 128 g, fat 64 g, carbs 255 g, fibre 29 g',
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

describe('startingFiguresNote', () => {
  it('says only the recommended figures come down', () => {
    expect(startingFiguresNote('fat_loss', false)).toBe('These are the figures to start with. They come down as your weight does.');
    expect(startingFiguresNote('fat_loss', true)).toBe(
      'These are the figures to start with. The recommended ones come down as your weight does. Your date keeps the same deficit to the end.',
    );
  });

  it('says a gain’s go up', () => {
    expect(startingFiguresNote('muscle_gain', false)).toBe(
      'These are the figures to start with. They go up a little as your weight does.',
    );
    expect(startingFiguresNote('muscle_gain', true)).toBe(
      'These are the figures to start with. The recommended ones go up a little as your weight does. Your date keeps the same surplus to the end.',
    );
  });
});

describe('goalCardText', () => {
  const recommended = goal({
    originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 72, targetDay: '2027-04-11',
    paceKind: 'percent', paceValue: 0.7,
  });
  const w = (day: Day, weightKg: number, bodyFatPct: number | null = null, muscleKg: number | null = null) =>
    ({ day, weightKg, bodyFatPct, muscleKg });
  const card = (weighIns: WeighIn[], today: Day, g = recommended) =>
    goalCardText(g, weighIns, weighIns.at(-1)?.weightKg ?? 80, today);

  it('shows how far along and when the target will be reached', () => {
    expect(card([w('2027-02-14', 76.4)], '2027-02-14')).toEqual({
      title: 'Fat loss',
      progress: expect.closeTo(0.45, 6),
      from: '80 kg',
      to: '72 kg',
      headline: '76.4 kg, 45% there',
      detail: 'On course for 15 Apr 2027. Target 11 Apr 2027.',
      body: null,
    });
  });

  it('keeps the same finish day until the next weigh-in', () => {
    const onPlan = 'On course for 11 Apr 2027. Target 11 Apr 2027.';
    expect(card([w('2026-12-27', 80)], '2026-12-27').detail).toBe(onPlan);
    expect(card([w('2026-12-27', 80)], '2027-01-02').detail).toBe(onPlan);
  });

  it('counts from the day the goal was set when the weight is older or was never weighed', () => {
    const onPlan = 'On course for 11 Apr 2027. Target 11 Apr 2027.';
    expect(card([w('2026-12-20', 80)], '2027-01-02').detail).toBe(onPlan);
    expect(card([], '2027-01-02').detail).toBe(onPlan);
  });

  it('never gives a finish day that has already gone', () => {
    expect(card([w('2027-03-01', 72.5)], '2027-04-05').detail).toBe('On course for 5 Apr 2027. Target 11 Apr 2027.');
  });

  it('never goes below 0% after a gain', () => {
    expect(card([w('2027-01-03', 81)], '2027-01-03')).toMatchObject({
      progress: 0, headline: '81 kg, 0% there', detail: 'On course for 1 May 2027. Target 11 Apr 2027.',
    });
  });

  it('asks for a second weigh-in before calling it reached', () => {
    const first = [w('2027-04-01', 72.6), w('2027-04-08', 72)];
    expect(card(first, '2027-04-08')).toMatchObject({
      progress: 1, headline: '72 kg, 100% there', detail: 'One more weigh-in at 72 kg or under and you are there.',
    });
    // Reaching it outranks a date that has passed.
    expect(card(first, '2027-04-20').detail).toBe('One more weigh-in at 72 kg or under and you are there.');
    expect(card([...first, w('2027-04-15', 71.8)], '2027-04-15')).toMatchObject({
      progress: 1, headline: '71.8 kg, 100% there', detail: 'You have reached 72 kg. Change your goal to Maintain to hold it.',
    });
  });

  it('does not round up to 100% before the target', () => {
    expect(card([w('2027-04-08', 72.02)], '2027-04-08').headline).toBe('72.02 kg, 99% there');
  });

  it('says when the date has passed, from the day after', () => {
    expect(card([w('2027-04-12', 73)], '2027-04-12')).toMatchObject({
      headline: '73 kg, 88% there', detail: 'Your target date, 11 Apr 2027, has passed. Set a new one.',
    });
    expect(card([w('2027-04-11', 73)], '2027-04-11').detail).toContain('On course for');
  });

  it('leaves the advice to a suggestion that gives it', () => {
    const there = [w('2027-04-08', 72), w('2027-04-15', 71.8)];
    const late = [w('2027-04-12', 73)];
    const detail = (weighIns: WeighIn[], suggested: Parameters<typeof goalCardText>[4]) =>
      goalCardText(recommended, weighIns, weighIns.at(-1)!.weightKg, '2027-04-15', suggested).detail;
    expect(detail(there, 'reached')).toBe('You have reached 72 kg.');
    expect(detail(late, 'date_passed')).toBe('Your target date, 11 Apr 2027, has passed.');
    // The suggestion names a day by the scale, so the card leaves out the one by the plan.
    expect(goalCardText(recommended, [w('2027-02-14', 76.4)], 76.4, '2027-02-14', 'late').detail).toBe('Target 11 Apr 2027.');
    for (const other of [null, 'burn', 'few_logs'] as const) {
      expect(detail(there, other)).toBe('You have reached 72 kg. Change your goal to Maintain to hold it.');
      expect(detail(late, other)).toBe('Your target date, 11 Apr 2027, has passed. Set a new one.');
    }
  });

  it('asks the goal carried over from before for a target', () => {
    expect(card([w('2027-01-03', 81)], '2027-01-03', goal({}))).toEqual({
      title: 'Fat loss', progress: null, from: null, to: null, headline: 'Losing 1 kg a week', detail: 'Set a target weight.', body: null,
    });
  });

  describe('muscle gain', () => {
    const gain = goal({
      kind: 'muscle_gain', originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 82, targetDay: '2027-03-07',
      paceKind: 'percent', paceValue: 0.25,
    });

    it('counts up to the target', () => {
      expect(card([w('2027-01-31', 81)], '2027-01-31', gain)).toEqual({
        title: 'Muscle gain', progress: expect.closeTo(0.5, 6), from: '80 kg', to: '82 kg',
        headline: '81 kg, 50% there', detail: 'On course for 7 Mar 2027. Target 7 Mar 2027.', body: null,
      });
    });

    it('never goes below 0% after a loss', () => {
      expect(card([w('2027-01-03', 79)], '2027-01-03', gain)).toMatchObject({ progress: 0, headline: '79 kg, 0% there' });
    });

    it('takes two weigh-ins to call it reached', () => {
      const first = [w('2027-02-28', 81.6), w('2027-03-07', 82)];
      expect(card(first, '2027-03-07', gain)).toMatchObject({
        headline: '82 kg, 100% there', detail: 'One more weigh-in at 82 kg or over and you are there.',
      });
      expect(card([...first, w('2027-03-14', 82.3)], '2027-03-14', gain).detail).toBe(
        'You have reached 82 kg. Change your goal to Maintain to hold it.',
      );
    });
  });

  it('has no progress to show for maintenance, only the weight now', () => {
    const hold = goal({ kind: 'maintenance', originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 80, paceValue: 0 });
    expect(card([w('2027-01-03', 80.4, 18.1)], '2027-01-03', hold)).toEqual({
      title: 'Maintenance', progress: null, from: null, to: null, headline: 'Holding 80 kg', detail: 'Now 80.4 kg.',
      body: 'Body fat 18.1%, lean 65.8 kg',
    });
  });

  describe('body line', () => {
    const latest = w('2027-02-14', 76.4, 18.1, 35.4);
    const body = (weighIns: WeighIn[], g = recommended) => card(weighIns, '2027-02-14', g).body;

    it('shows the latest reading', () => {
      expect(body([latest])).toBe('Body fat 18.1%, lean 62.6 kg, muscle 35.4 kg');
      expect(body([w('2027-02-14', 76.4, 18.1)])).toBe('Body fat 18.1%, lean 62.6 kg');
      expect(body([w('2027-02-14', 76.4, null, 35.4)])).toBe('Muscle 35.4 kg');
    });

    it('keeps showing it after a weigh-in without one', () => {
      expect(body([w('2027-02-07', 76.4, 18.1, 35.4), w('2027-02-14', 76)])).toBe('Body fat 18.1%, lean 62.6 kg, muscle 35.4 kg');
    });

    it('shows the change since the first reading of this effort', () => {
      expect(body([w('2026-12-27', 80, 20, 36), latest])).toBe(
        'Body fat 18.1% (down 1.9), lean 62.6 kg (down 1.4), muscle 35.4 kg (down 0.6)',
      );
      expect(body([w('2026-12-27', 80, 18.1, 35), latest])).toBe(
        'Body fat 18.1% (no change), lean 62.6 kg (down 2.9), muscle 35.4 kg (up 0.4)',
      );
    });

    it('ignores readings from before the effort began', () => {
      expect(body([w('2026-12-20', 80, 20, 36), latest])).toBe('Body fat 18.1%, lean 62.6 kg, muscle 35.4 kg');
      expect(body([w('2026-12-20', 80, 20, 36), latest], goal({}))).toBe('Body fat 18.1%, lean 62.6 kg, muscle 35.4 kg');
    });
  });
});

it('says how far an accepted suggestion moved the burn', () => {
  expect(burnAdjustNote(-250, 'kcal')).toBe(
    'Your burn here is 250 kcal a day lower than the formula gives, from a suggestion you accepted.',
  );
  expect(burnAdjustNote(100, 'kj')).toBe(
    'Your burn here is 420 kJ a day higher than the formula gives, from a suggestion you accepted.',
  );
  expect(burnAdjustNote(0, 'kcal')).toBeNull();
});
