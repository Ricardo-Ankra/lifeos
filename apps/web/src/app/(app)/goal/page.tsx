import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { CheckInCard } from '@/components/check-in-card';
import { checkInText } from '@/components/check-in-text';
import { DayWatch } from '@/components/day-watch';
import { BackIcon } from '@/components/icons';
import { goalBack } from '@/components/nav-links';
import { ProfileGate } from '@/components/profile-gate';
import { pagePad, pageTitle } from '@/components/ui';
import { getDb } from '@/db/client';
import { logDayFor } from '@/domain/dates';
import type { GoalVersion } from '@/domain/goal';
import { loadCheckIn } from '@/server/check-ins';
import { loadGoalScreen } from '@/server/goals';
import { GoalForm } from './goal-form';

/** Changes with the goal, so the form starts again from a goal an accepted suggestion saved. */
function formKey(goal: GoalVersion | null): string {
  return goal === null ? 'none' : [goal.kind, goal.targetWeightKg, goal.targetDay, goal.paceValue].join(' ');
}

export default async function GoalPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[]; tab?: string | string[] }>;
}) {
  const { userId } = await requireOwner();
  const now = new Date();
  const params = await searchParams;
  const back = goalBack(params.from, params.tab);
  const [screen, checkIn] = await Promise.all([
    loadGoalScreen(getDb(), userId, now),
    loadCheckIn(getDb(), userId, now),
  ]);
  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 pb-8 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link
            href={back.href}
            aria-label={back.label}
            className="-ml-2 grid size-11 place-items-center rounded-full text-ink hover:bg-sunken"
          >
            <BackIcon size={22} />
          </Link>
          <h1 className={pageTitle}>Goal</h1>
        </header>
        {screen.status === 'ok' ? (
          <>
            <CheckInCard
              shown={checkIn && { text: checkInText(checkIn.checkIn, screen.energyUnit), key: checkIn.key }}
              on="goal"
            />
            <GoalForm key={formKey(screen.current)} screen={screen} />
          </>
        ) : (
          <ProfileGate missing={screen.missing} />
        )}
      </main>
      <DayWatch renderedDay={logDayFor(now)} />
    </>
  );
}
