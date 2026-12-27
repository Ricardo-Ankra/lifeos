export type Sex = 'male' | 'female';
export type EnergyUnit = 'kcal' | 'kj';

const KJ_PER_KCAL = 4.184;

export function bmr(p: { sex: Sex; weightKg: number; heightCm: number; age: number }): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  return p.sex === 'male' ? base + 5 : base - 161;
}

/** Resting burn from lean mass (Cunningham 1991) when body fat is known, else Mifflin-St Jeor. */
export function restingBurn(p: {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
  bodyFatPct: number | null;
}): number {
  return p.bodyFatPct === null ? bmr(p) : 370 + 21.6 * p.weightKg * (1 - p.bodyFatPct / 100);
}

export function baselineBurn(bmrKcal: number): number {
  return bmrKcal * 1.2;
}

export function netExerciseKcal(a: { kcal: number; hours: number }, baselineKcal: number): number {
  return Math.max(0, a.kcal - (baselineKcal / 24) * a.hours);
}

export function kjToKcal(kj: number): number {
  return kj / KJ_PER_KCAL;
}

export function kcalToKj(kcal: number): number {
  return kcal * KJ_PER_KCAL;
}

/** The value `formatEnergy` shows, in the owner's unit and rounded, as a number. */
export function roundedEnergy(kcal: number, unit: EnergyUnit, roundTo: 1 | 10 = 1): number {
  const value = unit === 'kj' ? kcalToKj(kcal) : kcal;
  return Math.round(value / roundTo) * roundTo;
}

/** The figure `formatEnergy` shows, without the unit name: "1,340". */
export function formatEnergyNumber(kcal: number, unit: EnergyUnit, roundTo: 1 | 10 = 1): string {
  const rounded = roundedEnergy(kcal, unit, roundTo);
  return new Intl.NumberFormat('en-US').format(rounded);
}

export function formatEnergy(kcal: number, unit: EnergyUnit, roundTo: 1 | 10 = 1): string {
  return `${formatEnergyNumber(kcal, unit, roundTo)} ${unit === 'kj' ? 'kJ' : 'kcal'}`;
}
