import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BackIcon } from '@/components/icons';
import { goalSummary } from '@/components/goal-text';
import { goalHref, knownTab, settingsBack } from '@/components/nav-links';
import { noteText, pagePad, pageTitle, panel, secondaryButton, sectionTitle } from '@/components/ui';
import { formatLogDay, localDay, localMinutes, logDayFor, weekStartOf } from '@/domain/dates';
import { defaultFibre, defaultMacros, minOwnerFloor } from '@/domain/targets';
import { loadBody } from '@/server/body';
import { eaterDeleteImpact, listEaters } from '@/server/eaters';
import { listGoals } from '@/server/goals';
import { getProfile } from '@/server/profile';
import { latestRuns } from '@/server/shop/refresh';
import { loadWeekForecast } from '@/server/week';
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
  const weekStart = weekStartOf(logDayFor(now));
  const body = await loadBody(db, userId, weekStart);
  if (body.status !== 'ok' || body.profile.sex === null) return { macros: null, floorKcal: null, needsGoal: false };
  const week = await loadWeekForecast(db, userId, weekStart, now);
  let macros: SettingsDefaults['macros'] = null;
  if (week.status === 'ok') {
    const { intake } = week.forecast.dailyTarget;
    macros = { ...defaultMacros(body.weightKg, intake, week.goal.kind), fibreG: defaultFibre(intake) };
  }
  return {
    macros,
    floorKcal: Math.ceil(minOwnerFloor(body.profile.sex, body.bmrKcal)),
    needsGoal: week.status !== 'ok',
  };
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { userId } = await requireOwner();
  const { from } = await searchParams;
  const back = settingsBack(from);
  const goal = (await listGoals(getDb(), userId)).at(-1) ?? null;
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
    proteinG: profile.proteinG?.toString() ?? '',
    fatG: profile.fatG?.toString() ?? '',
    carbsG: profile.carbsG?.toString() ?? '',
    fibreG: profile.fibreG?.toString() ?? '',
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
      <section aria-labelledby="goal-title" className={`${panel} flex flex-col gap-4 p-5`}>
        <div className="flex flex-col gap-1">
          <h2 id="goal-title" className={sectionTitle}>
            Goal
          </h2>
          <p className={noteText}>{goalSummary(goal)}</p>
        </div>
        <Link href={goalHref('settings', knownTab(from)?.id)} className={secondaryButton}>
          {goal === null ? 'Set a goal' : 'Change goal'}
        </Link>
      </section>
      <SettingsForm initial={initial} defaults={defaults} />
      <Household eaters={eaters} impacts={impacts} />
      <Prices
        lastOk={runs.lastOk ? stamp(runs.lastOk) : null}
        last={runs.last ? { ...runs.last, when: stamp(runs.last.finishedAt) } : null}
      />
    </main>
  );
}
