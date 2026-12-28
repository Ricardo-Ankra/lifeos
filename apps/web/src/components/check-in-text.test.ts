import { describe, expect, it } from 'vitest';
import type { CheckIn } from '@/domain/check-in';
import { checkInText } from './check-in-text';

const burn = (loggedKcal: number, gapKcal: number, changeKcal = -gapKcal): CheckIn =>
  ({ kind: 'burn', weeks: 6, loggedKcal, gapKcal, changeKcal });
const late = { kind: 'late', weeks: 6, targetWeightKg: 72, targetDay: '2027-04-11' } as const;
const lean = { kind: 'lean', since: '2027-01-03', lostKg: 2.727, leanLostKg: 1.418 } as const;
const LOWER = 'Your burn looks lower than estimated';
const HIGHER = 'Your burn looks higher than estimated';
const LEAN = 'You may be losing muscle';
const LEAN_TEXT =
  'Since 3 Jan you have lost about 2.7 kg, and about 1.4 kg of that was lean mass. Slow down to 0.5% of your weight a week?';
const FEW = 'Not enough logged to tell why';

const rows: [CheckIn, string, string, 'accept' | 'goal' | 'none'][] = [
  [{ kind: 'reached', targetWeightKg: 72, canHold: true }, 'You have reached 72 kg',
    'Your last two weigh-ins are both there. Change your goal to Maintain and hold 72 kg?', 'accept'],
  [{ kind: 'reached', targetWeightKg: 72, canHold: false }, 'You have reached 72 kg',
    'Your last two weigh-ins are well past it. Choose what you want to do next.', 'goal'],
  [{ kind: 'date_passed', targetWeightKg: 72, targetDay: '2027-04-11' }, 'Your target date has passed',
    'You were aiming for 72 kg by 11 Apr 2027. Set a new date or target.', 'goal'],
  [burn(600, 250), LOWER,
    'Over 6 weeks you logged a 600 kcal daily deficit, but the scale shows about 350 kcal. Lower your estimated burn by 250 kcal a day?', 'accept'],
  [burn(100, -250), HIGHER,
    'Over 6 weeks you logged a 100 kcal daily deficit, but the scale shows about 350 kcal. Raise your estimated burn by 250 kcal a day?', 'accept'],
  [burn(100, 250), LOWER,
    'Over 6 weeks you logged a 100 kcal daily deficit, but the scale shows a surplus of about 150 kcal. Lower your estimated burn by 250 kcal a day?', 'accept'],
  [burn(-220, -250), HIGHER,
    'Over 6 weeks you logged a 220 kcal daily surplus, but the scale shows a deficit of about 30 kcal. Raise your estimated burn by 250 kcal a day?', 'accept'],
  [burn(0, -250), HIGHER,
    'Over 6 weeks you logged no deficit or surplus, but the scale shows a deficit of about 250 kcal. Raise your estimated burn by 250 kcal a day?', 'accept'],
  [burn(250, 250), LOWER,
    'Over 6 weeks you logged a 250 kcal daily deficit, but the scale shows no change. Lower your estimated burn by 250 kcal a day?', 'accept'],
  [burn(750, 400, -300), LOWER,
    'Over 6 weeks you logged a 750 kcal daily deficit, but the scale shows about 350 kcal. Lower your estimated burn by 300 kcal a day?', 'accept'],
  [{ ...late, day: '2027-06-15', paceKg: 0.32 }, 'You are on course for a later date',
    'At the pace of the last 6 weeks you will reach 72 kg on 15 Jun 2027, not 11 Apr 2027. Move your date?', 'accept'],
  [{ ...late, day: null, paceKg: null }, 'You are behind your date',
    'At the pace of the last 6 weeks, 72 kg is too far off to put a date to. Set a new date or target.', 'goal'],
  [{ ...lean, targetWeightKg: 72, day: '2027-05-03' }, LEAN, `${LEAN_TEXT} You would reach 72 kg on 3 May 2027.`, 'accept'],
  [{ ...lean, targetWeightKg: null, day: null }, LEAN, LEAN_TEXT, 'accept'],
  [{ kind: 'drifted', targetWeightKg: 80 }, 'Your weight has moved',
    'Your goal is to hold 80 kg, and your last two weigh-ins are both more than 3 kg from it. Set a new goal.', 'goal'],
  [{ kind: 'burn_limit', lowered: true }, 'The scale and your log still disagree',
    'Your estimated burn has already been changed by 500 kcal a day, the most LifeOS will do. Check that everything you eat is logged.', 'none'],
  [{ kind: 'burn_limit', lowered: false }, 'The scale and your log still disagree',
    'Your estimated burn has already been changed by 500 kcal a day, the most LifeOS will do. Check that your portions are not logged as bigger than they are.', 'none'],
  [{ kind: 'few_logs', unlogged: 12, days: 42, scale: 'behind' }, FEW,
    "The scale is behind the plan, but 12 of 42 days have no full log, so the app can't tell why.", 'none'],
  [{ kind: 'few_logs', unlogged: 12, days: 42, scale: 'ahead' }, FEW,
    "The scale is ahead of the plan, but 12 of 42 days have no full log, so the app can't tell why.", 'none'],
  [{ kind: 'few_logs', unlogged: 12, days: 42, scale: 'moving' }, FEW,
    "Your weight is moving, but 12 of 42 days have no full log, so the app can't tell why.", 'none'],
];

describe('checkInText', () => {
  it.each(rows)('%j', (checkIn, title, text, action) => {
    expect(checkInText(checkIn, 'kcal')).toEqual({ title, text, action });
  });

  it('gives figures in kJ that add up', () => {
    expect(checkInText(burn(600, 250), 'kj').text).toBe(
      'Over 6 weeks you logged a 2,510 kJ daily deficit, but the scale shows about 1,460 kJ. Lower your estimated burn by 1,050 kJ a day?',
    );
    // The gap alone would round to 1,060 kJ, but the change is 250 kcal.
    expect(checkInText(burn(600, 254, -250), 'kj').text).toContain('shows about 1,460 kJ. Lower your estimated burn by 1,050 kJ');
    expect(checkInText({ kind: 'burn_limit', lowered: true }, 'kj').text).toContain('changed by 2,090 kJ a day');
  });
});
