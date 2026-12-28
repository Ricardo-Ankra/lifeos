import { describe, expect, it } from 'vitest';
import type { Day } from './dates';
import { finishDay, goalInForce, lossKgPerWeek, paceKgPerWeek, type GoalVersion } from './goal';

const percent = { paceKind: 'percent', paceValue: 0.7 } as const;
const fixed = (paceValue: number) => ({ paceKind: 'fixed', paceValue }) as const;
const base: Omit<GoalVersion, 'startDay'> = {
  kind: 'fat_loss',
  originDay: null,
  originWeightKg: null,
  targetWeightKg: null,
  targetDay: null,
  ...fixed(1),
  burnAdjustKcal: 0,
  hiddenUntil: null,
};

it('works out kg a week, capping the percentage at 1 kg', () => {
  expect(paceKgPerWeek(percent, 80)).toBeCloseTo(0.56, 10);
  expect(paceKgPerWeek(percent, 150)).toBe(1);
  expect(paceKgPerWeek(fixed(0.5), 80)).toBe(0.5);
});

it('finds the finish day', () => {
  expect(finishDay({ kind: 'fat_loss', ...percent }, 80, 72, '2026-12-27')).toBe('2027-04-11'); // 105 days
  expect(finishDay({ kind: 'fat_loss', ...fixed(1) }, 80, 72, '2026-12-27')).toBe('2027-02-21');
  expect(finishDay({ kind: 'fat_loss', ...percent }, 150, 140, '2026-12-27')).toBe('2027-03-08'); // 1 kg a week to 142.9, then 0.7%
  expect(finishDay({ kind: 'fat_loss', ...fixed(1) }, 72, 72, '2026-12-27')).toBe('2026-12-27');
});

it('signs the weekly pace by kind', () => {
  expect(lossKgPerWeek({ kind: 'fat_loss', ...fixed(1) }, 80)).toBe(1);
  expect(lossKgPerWeek({ kind: 'maintenance', ...fixed(0) }, 80)).toBe(0);
  expect(lossKgPerWeek({ kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25 }, 80)).toBeCloseTo(-0.2, 10);
});

it('finds the finish day of a gain', () => {
  const g = { kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25 } as const;
  expect(finishDay(g, 80, 82, '2026-12-27')).toBe('2027-03-07'); // 70 days
  expect(finishDay({ kind: 'muscle_gain', ...fixed(0.25) }, 80, 82, '2026-12-27')).toBe('2027-02-21');
  expect(finishDay(g, 82, 82, '2026-12-27')).toBe('2026-12-27');
});

describe('goalInForce', () => {
  const v = (startDay: Day): GoalVersion => ({ ...base, startDay });
  const versions = [v('2026-12-23'), v('2000-01-01'), v('2026-12-28')];

  it('uses the latest version started by the week’s Sunday', () => {
    expect(goalInForce(versions, '2026-12-14')?.startDay).toBe('2000-01-01');
    expect(goalInForce(versions, '2026-12-21')?.startDay).toBe('2026-12-23'); // changed mid-week: the whole week
    expect(goalInForce(versions, '2026-12-28')?.startDay).toBe('2026-12-28');
  });

  it('uses the first version for earlier weeks, and null with none', () => {
    expect(goalInForce([v('2026-12-23')], '2026-11-30')?.startDay).toBe('2026-12-23');
    expect(goalInForce([], '2026-12-21')).toBeNull();
  });
});
