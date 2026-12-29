import { describe, expect, it } from 'vitest';
import type { Day } from './dates';
import {
  averageBodyFat,
  carryLimit,
  currentWeight,
  dailyTargetIntake,
  defaultFibre,
  defaultMacros,
  leanKg,
  minOwnerFloor,
  safetyFloor,
  sevenDayAverage,
  weeklyTargetDeficit,
} from './targets';

describe('safetyFloor', () => {
  it('is the max of BMR, the sex minimum and the owner floor', () => {
    expect(safetyFloor({ sex: 'male', bmrKcal: 1855, ownerFloorKcal: null })).toBe(1855);
    expect(safetyFloor({ sex: 'male', bmrKcal: 1400, ownerFloorKcal: null })).toBe(1500);
    expect(safetyFloor({ sex: 'female', bmrKcal: 1100, ownerFloorKcal: null })).toBe(1200);
    expect(safetyFloor({ sex: 'male', bmrKcal: 1855, ownerFloorKcal: 2000 })).toBe(2000);
    expect(safetyFloor({ sex: 'male', bmrKcal: 1855, ownerFloorKcal: 1600 })).toBe(1855);
  });
});

describe('minOwnerFloor', () => {
  it('is the floor without an owner value', () => {
    expect(minOwnerFloor('male', 1400)).toBe(1500);
    expect(minOwnerFloor('female', 1420.25)).toBe(1420.25);
  });
});

describe('weeklyTargetDeficit', () => {
  it('is goal times 7700 plus carry-in', () => {
    expect(weeklyTargetDeficit(1, 0)).toBe(7700);
    expect(weeklyTargetDeficit(0.5, 800)).toBe(4650);
  });
});

describe('carryLimit', () => {
  it('is a quarter of the target', () => {
    expect(carryLimit(7700, 2226)).toBe(1925);
  });
  it('never takes the goal intake below zero', () => {
    expect(carryLimit(7700, 1150)).toBe(350); // 7 x 1,150 less 7,700
    expect(carryLimit(7700, 1000)).toBe(0);
  });
});

describe('dailyTargetIntake', () => {
  it('uses the floor when the target would go below it', () => {
    expect(dailyTargetIntake(3050, 7700, 1600)).toEqual({ intake: 1950, floorBinds: false });
    expect(dailyTargetIntake(2226, 7700, 1855)).toEqual({ intake: 1855, floorBinds: true });
  });
});

describe('defaultMacros', () => {
  it('sets protein 2.0 g/kg, fat 0.8 g/kg and carbs for the rest', () => {
    expect(defaultMacros(90, 2000, 'fat_loss')).toEqual({ proteinG: 180, fatG: 72, carbsG: 158 });
  });
  it('sets protein by the kind of goal', () => {
    expect(defaultMacros(80, 2106, 'maintenance')).toEqual({ proteinG: 128, fatG: 64, carbsG: 255 });
    expect(defaultMacros(80, 2326, 'muscle_gain')).toEqual({ proteinG: 144, fatG: 64, carbsG: 294 });
  });
  it('never gives negative carbs', () => {
    expect(defaultMacros(90, 1200, 'fat_loss').carbsG).toBe(0);
  });
});

const w = [
  { day: '2026-12-01', weightKg: 95 },
  { day: '2026-12-08', weightKg: 91 },
  { day: '2026-12-10', weightKg: 90 },
  { day: '2026-12-14', weightKg: 89 },
];

describe('sevenDayAverage', () => {
  it('averages weigh-ins from day minus 6 to day', () => {
    expect(sevenDayAverage(w, '2026-12-14')).toBe(90);
  });
  it('is null with no weigh-ins in the window', () => {
    expect(sevenDayAverage(w, '2026-11-01')).toBeNull();
  });
});

describe('currentWeight', () => {
  it('uses the latest weigh-in, else the fallback', () => {
    expect(currentWeight(w, 100)).toBe(89);
    expect(currentWeight([], 100)).toBe(100);
    expect(currentWeight([], null)).toBeNull();
  });
});

describe('averageBodyFat', () => {
  it('averages body fat over the 56 days ending on the day asked', () => {
    const w = (day: Day, bodyFatPct: number | null) => ({ day, weightKg: 80, bodyFatPct });
    const all = [w('2026-10-25', 30), w('2026-10-26', 20), w('2026-12-01', null), w('2026-12-20', 18), w('2026-12-21', 5)];
    expect(averageBodyFat(all, '2026-12-20')).toBe(19); // 25 Oct is day 57, 21 Dec is later
    expect(averageBodyFat([w('2026-12-20', null)], '2026-12-20')).toBeNull();
  });
});

describe('defaultFibre', () => {
  it.each([
    [1600, 25],
    [1900, 27],
    [2600, 36],
  ])('at %s kcal the fibre target is %s g', (kcal, g) => {
    expect(defaultFibre(kcal)).toBe(g);
  });
});

describe('leanKg', () => {
  it('is the weight that is not fat', () => {
    expect(leanKg({ weightKg: 80, bodyFatPct: 20 })).toBe(64);
  });
});
