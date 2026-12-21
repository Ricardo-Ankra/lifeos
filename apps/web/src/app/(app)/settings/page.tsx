import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BackIcon } from '@/components/icons';
import { settingsBack } from '@/components/nav-links';
import { pagePad, pageTitle } from '@/components/ui';
import { formatLogDay, localDay, localMinutes, logDayFor, weekStartOf } from '@/domain/dates';
import { currentWeight, defaultMacros, minOwnerFloor } from '@/domain/targets';
import { eaterDeleteImpact, listEaters } from '@/server/eaters';
import { getProfile } from '@/server/profile';
import { latestRuns } from '@/server/shop/refresh';
import { loadWeekForecast } from '@/server/week';
import { listWeighIns } from '@/server/weigh-ins';
import { Household } from './household';
import { Prices } from './prices';
import { SettingsForm, type SettingsDefaults } from './settings-form';

// Refresh now: 50 s budget + 6 s gap + 15 s request timeout = 71 s at worst, under 90.
export const maxDuration = 90;

const pad = (n: number) => String(n).padStart(2, '0');

/** "Wednesday 16 Dec at 06:02", in Africa/Johannesburg. */
function stamp(at: Date): string {
  const minutes = localMinutes(at);
  return `${formatLogDay(localDay(at))} at ${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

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

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { userId } = await requireOwner();
  const back = settingsBack((await searchParams).from);
  const profile = await getProfile(getDb(), userId);
  const defaults = await loadDefaults(userId, new Date());
  const eaters = await listEaters(getDb(), userId);
  const impacts: Record<string, { planItems: number; removed: number }> = {};
  for (const e of eaters) if (!e.isOwner) impacts[e.id] = await eaterDeleteImpact(getDb(), userId, e.id);
  const runs = await latestRuns(getDb());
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
    <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
      <header className="flex items-center gap-2">
        <Link
          href={back.href}
          aria-label={back.label}
          className="-ml-2 grid size-11 place-items-center rounded-full text-ink hover:bg-sunken"
        >
          <BackIcon size={22} />
        </Link>
        <h1 className={pageTitle}>Settings</h1>
      </header>
      <SettingsForm initial={initial} defaults={defaults} />
      <Household eaters={eaters} impacts={impacts} />
      <Prices
        lastOk={runs.lastOk ? stamp(runs.lastOk) : null}
        last={runs.last ? { ...runs.last, when: stamp(runs.last.finishedAt) } : null}
      />
    </main>
  );
}
