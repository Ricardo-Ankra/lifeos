import { describe, expect, it } from 'vitest';
import { baselineBurn, bmr, formatEnergy, kcalToKj, kjToKcal, netExerciseKcal, restingBurn } from './energy';

describe('bmr', () => {
  it('uses Mifflin-St Jeor for men and women', () => {
    expect(bmr({ sex: 'male', weightKg: 90, heightCm: 180, age: 35 })).toBe(1855);
    expect(bmr({ sex: 'female', weightKg: 70, heightCm: 165, age: 30 })).toBe(1420.25);
  });
});

describe('baselineBurn', () => {
  it('is BMR times 1.2', () => {
    expect(baselineBurn(1855)).toBeCloseTo(2226, 6);
  });
});

describe('netExerciseKcal', () => {
  it('subtracts the baseline share for the activity hours', () => {
    expect(netExerciseKcal({ kcal: 600, hours: 1 }, 2226)).toBeCloseTo(507.25, 6);
  });
  it('never goes below zero', () => {
    expect(netExerciseKcal({ kcal: 50, hours: 1 }, 2226)).toBe(0);
  });
});

describe('kjToKcal and kcalToKj', () => {
  it('convert at 4.184', () => {
    expect(kjToKcal(4184)).toBeCloseTo(1000, 9);
    expect(kcalToKj(1000)).toBeCloseTo(4184, 9);
  });
});

describe('formatEnergy', () => {
  it('formats kcal and kJ with separators and rounding', () => {
    expect(formatEnergy(1783.3, 'kcal')).toBe('1,783 kcal');
    expect(formatEnergy(1783.3, 'kj')).toBe('7,461 kJ');
    expect(formatEnergy(1266.67, 'kcal', 10)).toBe('1,270 kcal');
  });
});

describe('restingBurn', () => {
  it.each([[16, 1821.52], [20, 1752.4], [24, 1683.28]])('uses lean mass at %i%% body fat', (bodyFatPct, kcal) => {
    expect(restingBurn({ sex: 'male', weightKg: 80, heightCm: 180, age: 35, bodyFatPct })).toBeCloseTo(kcal, 6);
  });
  it('uses Mifflin-St Jeor with no reading', () => {
    expect(restingBurn({ sex: 'male', weightKg: 80, heightCm: 180, age: 35, bodyFatPct: null })).toBe(1755);
  });
});
