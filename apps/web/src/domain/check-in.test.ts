import { describe, expect, it } from 'vitest';
import { balanceWindow, findCheckIn, type BalanceDay } from './check-in';
import { addDays, type Day } from './dates';
import type { GoalVersion } from './goal';
import type { GoalContext } from './goal-plan';
import type { WeighIn } from './targets';

const today = '2027-02-14';
const goal: GoalVersion = { kind: 'fat_loss', startDay: '2026-12-27', originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 72,
  targetDay: '2027-04-11', paceKind: 'percent', paceValue: 0.7, burnAdjustKcal: 0, hiddenUntil: null };
const hold = { kind: 'maintenance', targetWeightKg: 80, targetDay: null, paceKind: 'fixed', paceValue: 0 } as const;
const gain = { kind: 'muscle_gain', targetWeightKg: 82, targetDay: '2027-05-02', paceValue: 0.25, originWeightKg: 79.4 } as const;
/** n weekly weigh-ins from 79.4 kg on a straight line that a daily deficit of `scale` gives. */
const weekly = (n: number, scale: number, from = '2027-01-03'): WeighIn[] =>
  Array.from({ length: n }, (_, i) => ({ day: addDays(from, 7 * i), weightKg: 79.4 - (scale * 7 * i) / 7700 }));
/** n days at a deficit, up to 13 Feb; the first `automatic` of them unlogged at 0, the next `rated` rated by the owner. */
const log = (n: number, deficitKcal: number, automatic = 0, rated = 0): BalanceDay[] =>
  Array.from({ length: n }, (_, i) => ({
    day: addDays('2027-02-14', i - n),
    deficitKcal: i < automatic ? 0 : deficitKcal,
    fullLog: i >= automatic + rated,
    automatic: i < automatic,
  }));
/** findCheckIn with 7 weigh-ins showing 350 and 42 full days logged at 600, unless told otherwise. ctx as in goal-plan.test.ts, at the last weight. */
const find = (
  over: { goal?: Partial<GoalVersion>; weighIns?: WeighIn[]; days?: BalanceDay[]; scale?: number; logged?: number; today?: Day } = {},
) => {
  const weighIns = over.weighIns ?? weekly(7, over.scale ?? 350);
  const context: GoalContext = {
    today: over.today ?? today, weightKg: weighIns.at(-1)?.weightKg ?? 80, heightCm: 180, baselineKcal: 2106, minimumKcal: 1755,
    typed: { proteinG: null, fatG: null, carbsG: null, fibreG: null },
  };
  return findCheckIn({ goal: { ...goal, ...over.goal }, weighIns, context, days: over.days ?? log(42, over.logged ?? 600) });
};
const lastTwo = (a: number, b: number) => ({ weighIns: [{ day: '2027-02-07', weightKg: a }, { day: today, weightKg: b }], days: [] });

describe('the burn', () => {
  it.each([
    // logged, already adjusted, change
    [600, 0, -250], [100, 0, 250], [750, 0, -300], [600, -400, -100], [540, 0, -190],
  ])('logged %i with %i adjusted changes it by %i', (logged, burnAdjustKcal, changeKcal) => {
    expect(find({ logged, goal: { burnAdjustKcal } })).toMatchObject({ kind: 'burn', weeks: 6, changeKcal,
      loggedKcal: expect.closeTo(logged, 6), gapKcal: expect.closeTo(logged - 350, 6) });
  });
  it('says so at the limit', () => expect(find({ goal: { burnAdjustKcal: -500 } })).toEqual({ kind: 'burn_limit', lowered: true }));
  it('says which way at the other limit', () =>
    expect(find({ logged: 100, goal: { burnAdjustKcal: 500 } })).toEqual({ kind: 'burn_limit', lowered: false }));
  it('ignores a gap inside the noise', () => expect(find({ logged: 530 })?.kind).toBe('late'));
  it('works on maintenance too', () => expect(find({ goal: hold, scale: 250, logged: 0 })).toMatchObject({ kind: 'burn', changeKcal: 250 }));
  it('uses the smaller gap when some days are a guess', () =>
    expect(find({ days: log(42, 600, 2) })).toMatchObject({ kind: 'burn', loggedKcal: expect.closeTo(571.43, 2), changeKcal: -230 }));
  it('says nothing when the missed days could explain it', () => expect(find({ days: log(42, 600, 10) })).toBeNull());
  it('counts a rated day as rated in both', () => expect(find({ days: log(42, 600, 0, 10) })).toMatchObject({ changeKcal: -250 }));
});

describe('when it may speak', () => {
  const five = weekly(5, 200, '2027-01-17'); // 28 days
  it('needs five weigh-ins', () =>
    expect(find({ weighIns: [0, 10, 20, 30].map((i) => ({ day: addDays('2027-01-15', i), weightKg: 79.4 - i * 0.03 })) })).toBeNull());
  it('needs 28 days', () => {
    expect(find({ weighIns: [0, 7, 14, 21, 27].map((i) => ({ day: addDays('2027-01-18', i), weightKg: 79.4 - i * 0.01 })) })).toBeNull();
    expect(find({ weighIns: five })).toMatchObject({ kind: 'burn', weeks: 4 });
  });
  it('needs a weigh-in in the last 10 days', () => {
    expect(find({ today: '2027-02-24' })?.kind).toBe('burn');
    expect(find({ today: '2027-02-25' })).toBeNull();
  });
  it('leaves out the first week of the goal', () => {
    expect(find({ weighIns: five, goal: { originDay: '2027-01-10' } })?.kind).toBe('burn');
    expect(find({ weighIns: five, goal: { originDay: '2027-01-11' } })).toBeNull();
  });
  it('needs a full log on 3 days in 4', () => {
    expect(find({ weighIns: five, days: log(28, 600, 0, 7) })?.kind).toBe('burn');
    expect(find({ weighIns: five, days: log(28, 600, 0, 8) })).toEqual({ kind: 'few_logs', unlogged: 8, days: 28, scale: 'behind' });
  });
  it('gives the days to load', () => {
    expect(balanceWindow(goal, weekly(7, 350), today)).toEqual({ from: '2027-01-03', to: '2027-02-13' });
    expect(balanceWindow({ ...goal, originDay: null }, weekly(12, 350, '2026-11-29'), today)).toEqual({ from: '2026-12-20', to: '2027-02-13' });
    expect(balanceWindow(goal, [], today)).toBeNull();
  });
  it('waits until the day it was hidden to', () => {
    expect(find({ goal: { hiddenUntil: '2027-02-15' } })).toBeNull();
    expect(find({ goal: { hiddenUntil: today } })?.kind).toBe('burn');
  });
});

describe('too few full logs', () => {
  it('is quiet when the scale is on plan', () => expect(find({ scale: 600, days: log(42, 600, 0, 12) })).toBeNull());
  it.each([[hold, 350, 'moving'], [gain, 0, 'behind'], [{}, 900, 'ahead']])('says how the scale stands', (g, scale, word) =>
    expect(find({ goal: g, scale, days: log(42, 0, 12) })).toEqual({ kind: 'few_logs', unlogged: 12, days: 42, scale: word }));
});

describe('the target', () => {
  it('is reached after two weigh-ins, either way', () => {
    expect(find(lastTwo(72, 71.8))).toEqual({ kind: 'reached', targetWeightKg: 72, canHold: true });
    expect(find(lastTwo(72.1, 71.8))).toBeNull();
    expect(find(lastTwo(69, 68.9))).toMatchObject({ canHold: false }); // more than 3 kg past
    expect(find({ ...lastTwo(82, 82.1), goal: gain })).toMatchObject({ kind: 'reached', targetWeightKg: 82 });
  });
  it('has a date that can pass', () => {
    expect(find({ ...lastTwo(75, 74), today: '2027-04-11' })).toBeNull();
    expect(find({ ...lastTwo(75, 74), today: '2027-04-12' })).toEqual({ kind: 'date_passed', targetWeightKg: 72, targetDay: '2027-04-11' });
    expect(find({ ...lastTwo(75, 71.9), today: '2027-04-12' })).toBeNull(); // one more weigh-in decides
  });
  it('moves the date when the scale and the log both say late', () => {
    expect(find({ logged: 350 })).toMatchObject({ kind: 'late', weeks: 6, targetDay: '2027-04-11', day: '2027-06-15', paceKg: expect.closeTo(0.31766, 4) });
    // 14 days late, and by more than the 0.61 kg the line itself may be out
    expect(find({ scale: 460, logged: 460 })).toMatchObject({ kind: 'late', day: '2027-05-07' }); // 0.71 kg short on 25 Apr
    expect(find({ scale: 470, logged: 470 })).toBeNull(); // 0.56 kg short
    expect(find({ scale: -120, logged: -120, goal: { ...gain, targetWeightKg: 83 } })).toMatchObject({ kind: 'late', day: '2027-08-22' });
  });
  it('leaves a slow scale alone when the log is on time', () =>
    expect(find({ weighIns: weekly(5, 350, '2027-01-17'), days: log(28, 620), goal: { targetDay: '2027-05-01' } })).toBeNull());
  it('names no date slower than a goal may be, or when moving the wrong way', () => {
    expect(find({ scale: 200, logged: 200 })).toMatchObject({ kind: 'late', day: null, paceKg: null });
    expect(find({ scale: -100, logged: -100 })).toMatchObject({ kind: 'late', day: null });
  });
  it('says nothing about lateness this close to the target, or when only the last weigh-in is there', () => {
    // 0.4 kg to go: the Goal screen would take no date for it
    expect(find({ scale: 0, logged: 0, goal: { targetWeightKg: 79 } })).toBeNull();
    const there = weekly(7, 0).map((w, i) => (i === 6 ? { ...w, weightKg: 79 } : w));
    expect(find({ weighIns: there, logged: 0, goal: { targetWeightKg: 79 } })).toBeNull();
  });
  it('waits for the next weigh-in when the trend from an old one would need too fast a pace now', () =>
    // 0.95 kg a week, 3.9 kg to go, last weighed 10 days ago: 19 days are left for it
    expect(
      find({ scale: 1045, logged: 1045, today: '2027-02-24', goal: { targetWeightKg: 69.8, targetDay: '2027-02-24' } }),
    ).toBeNull());
  it.each([[76.9, 76.8, true], [77, 76.8, false], [83.1, 76.8, false]])('held at 80, %f then %f drifted: %s', (a, b, yes) =>
    expect(find({ ...lastTwo(a, b), goal: hold })).toEqual(yes ? { kind: 'drifted', targetWeightKg: 80 } : null));
});

describe('lean mass', () => {
  /** On plan at 600 a day, with body fat on the first two and last two weigh-ins. */
  const scans = (first: number, last: number) =>
    weekly(7, 600).map((w, i) => ({ ...w, bodyFatPct: i < 2 ? first : i > 4 ? last : null }));
  it('slows down when over 40% of the loss is lean', () => {
    expect(find({ weighIns: scans(20, 19) })).toEqual({ kind: 'lean', since: '2027-01-03', lostKg: expect.closeTo(2.727, 3),
      leanLostKg: expect.closeTo(1.418, 3), targetWeightKg: 72, day: '2027-05-03' });
    expect(find({ weighIns: scans(20, 18) })).toBeNull();
  });
  it('needs four scans and a pace above 0.5%', () => {
    expect(find({ weighIns: scans(20, 19).filter((_, i) => i !== 5), days: log(42, 600) })).toBeNull();
    expect(find({ weighIns: scans(20, 19), goal: { paceValue: 0.5 } })).toBeNull();
  });
  it('has no date without a target', () =>
    expect(find({ weighIns: scans(20, 19), goal: { originDay: null, originWeightKg: null, targetWeightKg: null, targetDay: null, paceKind: 'fixed', paceValue: 1 } }))
      .toMatchObject({ kind: 'lean', targetWeightKg: null, day: null }));
});

it.each([[[]], [[{ day: today, weightKg: 79 }]]])('has nothing to say with %j', (weighIns) =>
  expect(find({ weighIns, days: [] })).toBeNull());

describe('eating that is not even', () => {
  const kcal = (from: number, to: number, special: number) =>
    Array.from({ length: 56 }, (_, i) => (i >= from && i < to ? special : 600));
  /** A weigh-in every `step` days for 8 weeks that follows the log exactly. */
  const perfect = (deficits: number[], step: number) => {
    const start = addDays(today, -56);
    const days = deficits.map((deficitKcal, i): BalanceDay => ({ day: addDays(start, i), deficitKcal, fullLog: deficitKcal === 600, automatic: false }));
    const weighIns: WeighIn[] = [];
    for (let i = 0; i <= 56; i += step) {
      weighIns.push({ day: addDays(start, i), weightKg: 79.4 - deficits.slice(0, i).reduce((a, b) => a + b, 0) / 7700 });
    }
    return { weighIns, days, goal: { startDay: '2026-11-01', originDay: '2026-11-01', targetDay: '2027-06-30' } };
  };
  it.each([
    ['ten blowout days in the middle', kcal(23, 33, -1000), 7],
    ['the same, weighed daily', kcal(23, 33, -1000), 1],
    ['ten blowout days at the end', kcal(46, 56, -1000), 7],
    ['the same, weighed daily', kcal(46, 56, -1000), 1],
    ['ten big days at the start, weighed daily', kcal(0, 10, -500), 1],
  ])('is no fault of the burn: %s', (_, deficits, step) => expect(find(perfect(deficits, step))?.kind).not.toBe('burn'));
  it('still finds a burn that is off', () => {
    const { weighIns, days, goal } = perfect(kcal(23, 33, -1000), 1);
    const slower = weighIns.map((w, i) => ({ ...w, weightKg: w.weightKg + (i * 200) / 7700 }));
    expect(find({ weighIns: slower, days, goal })).toMatchObject({ kind: 'burn', changeKcal: -200, gapKcal: expect.closeTo(200, 6) });
  });
});

describe('one watery weigh-in', () => {
  it('does not make a goal on plan late', () => {
    // 80 to 84 kg at the recommended pace, log and scale on plan, but the last weigh-in 0.6 kg low
    const weighIns = weekly(7, -220).map((w, i) => (i === 6 ? { ...w, weightKg: w.weightKg - 0.6 } : w));
    const slow = { ...gain, targetWeightKg: 83.4, targetDay: addDays('2027-01-03', 141) };
    expect(find({ weighIns, logged: -220, goal: slow })).toBeNull();
  });
  it('does not put a slow loss out of reach', () => {
    const weighIns = weekly(7, 275).map((w, i) => (i === 6 ? { ...w, weightKg: w.weightKg + 0.6 } : w));
    const slow = { paceKind: 'fixed', paceValue: 0.25, targetDay: addDays('2027-01-03', 208) } as const;
    expect(find({ weighIns, logged: 275, goal: slow })).toBeNull();
  });
});

describe('a goal changed part-way', () => {
  const since = (startDay: Day) => ({ startDay });
  it('is not called late by weeks from before the change', () => {
    expect(find({ logged: 350, goal: since(today) })).toBeNull();
    // Four weeks and five weigh-ins of its own are enough.
    expect(find({ logged: 350, goal: since('2027-01-17') })).toMatchObject({ kind: 'late', weeks: 4 });
    expect(find({ logged: 350, goal: since('2027-01-18') })).toBeNull();
  });
  it('is not held against the log or the scale from before it either', () => {
    expect(find({ scale: 200, days: log(42, 600, 0, 12), goal: since('2027-01-18') })).toBeNull();
    // The 12 days with no full log came before 17 Jan, bar none after it.
    expect(find({ scale: 200, days: log(42, 200, 0, 12), goal: since('2027-01-17') })).toMatchObject({ kind: 'late', weeks: 4 });
  });
  it('still has its burn checked over every week, since that is about the person', () =>
    expect(find({ goal: since(today) })).toMatchObject({ kind: 'burn', weeks: 6, changeKcal: -250 }));
});
