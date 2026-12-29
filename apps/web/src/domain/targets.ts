import { addDays, type Day } from './dates';
import type { Sex } from './energy';
import type { GoalKind } from './goal';

export const KCAL_PER_KG_FAT = 7700;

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

/** The most one week can carry into the next: a quarter of its target, and never so much that the goal intake falls below zero. */
export function carryLimit(weeklyTargetKcal: number, baselineKcal: number): number {
  return Math.max(0, Math.min(weeklyTargetKcal / 4, baselineKcal * 7 - weeklyTargetKcal));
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

/** From Morton 2018 (maintenance), Iraki 2019 (gain) and, higher while dieting, Mettler 2010 and Helms 2014. */
const PROTEIN_G_PER_KG: Record<GoalKind, number> = { fat_loss: 2.0, maintenance: 1.6, muscle_gain: 1.8 };

export function defaultMacros(
  weightKg: number,
  intakeKcal: number,
  kind: GoalKind,
): { proteinG: number; fatG: number; carbsG: number } {
  const proteinG = Math.round(weightKg * PROTEIN_G_PER_KG[kind]);
  const fatG = Math.round(weightKg * 0.8);
  const carbsG = Math.max(0, Math.round((intakeKcal - proteinG * 4 - fatG * 9) / 4));
  return { proteinG, fatG, carbsG };
}

/** 14 g for each 1,000 kcal, and never below 25 g, the European Food Safety Authority's figure for adults. */
export function defaultFibre(intakeKcal: number): number {
  return Math.max(25, Math.round((intakeKcal * 14) / 1000));
}

/** `bodyFatPct` and `muscleKg` come from an InBody scan, when there was one. */
export type WeighIn = { day: Day; weightKg: number; bodyFatPct?: number | null; muscleKg?: number | null };

const BODY_FAT_DAYS = 56;

/** The body fat readings of the 56 days ending on `upTo`, averaged, since one scan swings with water. */
export function averageBodyFat(weighIns: WeighIn[], upTo: Day): number | null {
  const from = addDays(upTo, -(BODY_FAT_DAYS - 1));
  const readings = weighIns
    .filter((w) => w.day >= from && w.day <= upTo)
    .flatMap((w) => (typeof w.bodyFatPct === 'number' ? [w.bodyFatPct] : []));
  if (readings.length === 0) return null;
  return readings.reduce((sum, r) => sum + r, 0) / readings.length;
}

export function leanKg(w: { weightKg: number; bodyFatPct: number }): number {
  return w.weightKg * (1 - w.bodyFatPct / 100);
}

export function sevenDayAverage(weighIns: WeighIn[], day: Day): number | null {
  const from = addDays(day, -6);
  const inWindow = weighIns.filter((w) => w.day >= from && w.day <= day);
  if (inWindow.length === 0) return null;
  return inWindow.reduce((sum, w) => sum + w.weightKg, 0) / inWindow.length;
}

export function currentWeight(weighIns: WeighIn[], fallbackKg: number | null): number | null {
  return latestWeighIn(weighIns)?.weightKg ?? fallbackKg;
}

export function latestWeighIn<T extends WeighIn>(weighIns: T[]): T | null {
  if (weighIns.length === 0) return null;
  return weighIns.reduce((latest, w) => (w.day > latest.day ? w : latest));
}
