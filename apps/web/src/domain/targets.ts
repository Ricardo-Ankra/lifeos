import { addDays, type Day } from './dates';
import type { Sex } from './energy';

const KCAL_PER_KG_FAT = 7700;

export function minOwnerFloor(sex: Sex, bmrKcal: number): number {
  return Math.max(bmrKcal, sex === 'male' ? 1500 : 1200);
}

export function safetyFloor(p: {
  sex: Sex;
  bmrKcal: number;
  ownerFloorKcal: number | null;
}): number {
  const min = minOwnerFloor(p.sex, p.bmrKcal);
  return p.ownerFloorKcal === null ? min : Math.max(min, p.ownerFloorKcal);
}

export function weeklyTargetDeficit(goalKgPerWeek: number, carryInKcal: number): number {
  return goalKgPerWeek * KCAL_PER_KG_FAT + carryInKcal;
}

export function dailyTargetIntake(
  baselineKcal: number,
  weeklyDeficitKcal: number,
  floorKcal: number,
): { intake: number; floorBinds: boolean } {
  const wanted = baselineKcal - weeklyDeficitKcal / 7;
  return wanted < floorKcal
    ? { intake: floorKcal, floorBinds: true }
    : { intake: wanted, floorBinds: false };
}

export function defaultMacros(
  weightKg: number,
  intakeKcal: number,
): { proteinG: number; fatG: number; carbsG: number } {
  const proteinG = Math.round(weightKg * 2.0);
  const fatG = Math.round(weightKg * 0.8);
  const carbsG = Math.max(0, Math.round((intakeKcal - proteinG * 4 - fatG * 9) / 4));
  return { proteinG, fatG, carbsG };
}

export function checkGoal(
  goalKgPerWeek: number,
  weightKg: number,
): { ok: boolean; warning: boolean } {
  const ok = goalKgPerWeek >= 0.25 && goalKgPerWeek <= 1.0;
  return { ok, warning: ok && goalKgPerWeek > weightKg * 0.01 };
}

export type WeighIn = { day: Day; weightKg: number };

export function sevenDayAverage(weighIns: WeighIn[], day: Day): number | null {
  const from = addDays(day, -6);
  const inWindow = weighIns.filter((w) => w.day >= from && w.day <= day);
  if (inWindow.length === 0) return null;
  return inWindow.reduce((sum, w) => sum + w.weightKg, 0) / inWindow.length;
}

export function currentWeight(weighIns: WeighIn[], fallbackKg: number | null): number | null {
  if (weighIns.length === 0) return fallbackKg;
  return weighIns.reduce((latest, w) => (w.day > latest.day ? w : latest)).weightKg;
}
