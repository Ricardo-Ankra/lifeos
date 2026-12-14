import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { logDayFor, weekStartOf } from '@/domain/dates';
import { currentWeight, defaultMacros, minOwnerFloor } from '@/domain/targets';
import { getProfile } from '@/server/profile';
import { loadWeekForecast } from '@/server/week';
import { listWeighIns } from '@/server/weigh-ins';
import { SettingsForm, type SettingsDefaults } from './settings-form';

async function loadDefaults(userId: string, now: Date): Promise<SettingsDefaults> {
  const db = getDb();
  const today = logDayFor(now);
  const week = await loadWeekForecast(db, userId, weekStartOf(today), now);
  if (week.status !== 'ok') return { macros: null, floorKcal: null };
  const profile = await getProfile(db, userId);
  const weighIns = await listWeighIns(db, userId, '1900-01-01', today);
  const weight = currentWeight(weighIns, profile.startWeightKg);
  if (weight === null || profile.sex === null) return { macros: null, floorKcal: null };
  return {
    macros: defaultMacros(weight, week.forecast.dailyTarget.intake),
    floorKcal: Math.ceil(minOwnerFloor(profile.sex, week.bmrKcal)),
  };
}

export default async function SettingsPage() {
  const { userId } = await requireOwner();
  const profile = await getProfile(getDb(), userId);
  const defaults = await loadDefaults(userId, new Date());
  const initial = {
    sex: profile.sex ?? '',
    birthDate: profile.birthDate ?? '',
    heightCm: profile.heightCm?.toString() ?? '',
    startWeightKg: profile.startWeightKg?.toString() ?? '',
    goalKgPerWeek: profile.goalKgPerWeek.toString(),
    proteinG: profile.proteinG?.toString() ?? '',
    fatG: profile.fatG?.toString() ?? '',
    carbsG: profile.carbsG?.toString() ?? '',
    ownerFloorKcal: profile.ownerFloorKcal?.toString() ?? '',
    energyUnit: profile.energyUnit,
  };
  return (
    <main className="flex flex-1 flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <SettingsForm initial={initial} defaults={defaults} />
    </main>
  );
}
