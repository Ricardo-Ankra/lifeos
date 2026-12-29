import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { EnergyText } from '@/components/energy-text';
import { fibreText } from '@/components/macro-text';
import { ForecastStrip, plannedDayText } from '@/components/forecast-strip';
import { BackIcon, ChevronIcon } from '@/components/icons';
import type { RecipeOption } from '@/components/meal-picker';
import { SettingsLink } from '@/components/settings-link';
import { ProfileGate } from '@/components/profile-gate';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { WeekDays } from '@/components/week/day-strip';
import { WeekMacros } from '@/components/week/week-macros';
import { OfflineNote } from '@/components/week/plan-parts';
import { CopyLastWeekButton, PlanSlot } from '@/components/week/plan-slot';
import { CopyWorkoutsButton, WorkoutsPanel } from '@/components/workouts/week-workouts';
import { addDays, formatLongDay, formatWeekRange, logDayFor, weekDays, weekStartOf, type Day } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { withoutSmallGap } from '@/domain/fibre';
import { onTarget, weekMacroSummary } from '@/domain/macros';
import { ZERO } from '@/domain/nutrition';
import { SLOTS } from '@/domain/plan';
import { workoutsToCome } from '@/domain/planned-workouts';
import { listEaters, type EaterView } from '@/server/eaters';
import { ValidationError } from '@/server/errors';
import { checkPlanWeek, countPlanItemsInWeek, loadWeekPlan, type DayPlan } from '@/server/plan';
import {
  canCopyWorkouts,
  listPastSessions,
  loadWeekWorkouts,
  type DayWorkouts,
  type PastSession,
} from '@/server/planned-workouts';
import { listRecipes } from '@/server/recipes';
import { loadForecastWith, loadWeekForecast } from '@/server/week';

/** The Monday asked for, or null when it is not a Monday inside the planning window. */
function plannableWeek(start: string, now: Date): Day | null {
  try {
    return checkPlanWeek(start, now);
  } catch (err) {
    if (err instanceof ValidationError) return null;
    throw err;
  }
}

const arrow = 'grid size-11 place-items-center rounded-full bg-panel text-ink hover:bg-sunken';

function Header({ weekStart, now }: { weekStart: Day; now: Date }) {
  const previous = addDays(weekStart, -7);
  const next = addDays(weekStart, 7);
  const link = (start: Day, label: string, icon: React.ReactNode) =>
    plannableWeek(start, now) ? (
      <Link href={`/week?start=${start}`} aria-label={label} className={arrow}>
        {icon}
      </Link>
    ) : (
      <span aria-hidden="true" className="size-11" />
    );
  return (
    <header className="flex items-center justify-between gap-3">
      <div>
        <h1 className={pageTitle}>Week</h1>
        <p className="text-sm font-semibold text-muted">{formatWeekRange(weekStart)}</p>
      </div>
      <div className="flex gap-2">
        {link(previous, 'Previous week', <BackIcon size={22} />)}
        {link(next, 'Next week', <ChevronIcon size={22} />)}
        <SettingsLink from="week" />
      </div>
    </header>
  );
}

/** One day of the plan: its energy and macros, each meal time, then its workouts. */
function DayPanel({
  plan,
  eaters,
  recipes,
  unit,
  today,
  weekStart,
  days,
  targetIntake,
  minimumKcal,
  proteinOnTarget,
  workoutText,
  workouts,
  pastSessions,
  weightKg,
  drawnAt,
}: {
  plan: DayPlan;
  eaters: EaterView[];
  recipes: RecipeOption[];
  unit: EnergyUnit;
  today: Day;
  weekStart: Day;
  days: Day[];
  targetIntake: number;
  /** Set only when the goal intake is below the minimum, so the day can say where the floor is. */
  minimumKcal: number | null;
  /** A past day whose protein reached the target; false for today and days to come. */
  proteinOnTarget: boolean;
  /** What the day's workouts to come would add to its target, on maintenance and gain. */
  workoutText: string | null;
  workouts: DayWorkouts;
  pastSessions: PastSession[];
  weightKg: number;
  drawnAt: number;
}) {
  const total = plan.total ?? ZERO;
  const titleId = `day-title-${plan.day}`;
  return (
    <>
      <section aria-labelledby={titleId} className="flex flex-col gap-0.5 px-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 id={titleId} className={sectionTitle}>
            {formatLongDay(plan.day)}
          </h2>
          <p className="text-sm font-semibold text-muted">
            <span className="font-bold text-ink">{formatEnergy(total.kcal, unit).replace(/ (kcal|kJ)$/, '')}</span> of{' '}
            <EnergyText kcal={targetIntake} unit={unit} roundTo={10} />
          </p>
        </div>
        {workoutText && <p className="text-sm font-semibold text-muted">{workoutText}</p>}
        {minimumKcal !== null && (
          <p className="text-sm font-semibold text-muted">
            Your minimum is <EnergyText kcal={minimumKcal} unit={unit} roundTo={10} />.
          </p>
        )}
        <p className="text-sm font-semibold text-muted">
          P {Math.round(total.proteinG)} g · C {Math.round(total.carbsG)} g · F {Math.round(total.fatG)} g ·{' '}
          {fibreText(withoutSmallGap(total))}
        </p>
        {proteinOnTarget && (
          <p className="text-sm font-semibold text-muted">
            Protein on target <span aria-hidden="true">✓</span>
          </p>
        )}
      </section>

      {recipes.length === 0 ? (
        <p className={`${panel} px-5 py-4`}>
          <Link href="/meals/new" className="text-[0.9375rem] font-bold text-ink underline underline-offset-4">
            Build a meal first, then plan it here.
          </Link>
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {SLOTS.map((slot) => (
            <PlanSlot
              key={slot}
              slot={slot}
              items={plan.items.filter((i) => i.slot === slot)}
              eaters={eaters}
              recipes={recipes}
              unit={unit}
              today={today}
              weekStart={weekStart}
              days={days}
              selectedDay={plan.day}
            />
          ))}
        </div>
      )}
      {plan.alsoLogged && (
        <p className={`${noteText} -mt-2 px-1`}>
          Also logged: <EnergyText kcal={plan.alsoLogged.kcal} unit={unit} />
        </p>
      )}
      <WorkoutsPanel
        workouts={workouts}
        pastSessions={pastSessions}
        days={days}
        weightKg={weightKg}
        unit={unit}
        today={today}
        drawnAt={drawnAt}
      />
    </>
  );
}

export default async function WeekPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string | string[]; day?: string | string[] }>;
}) {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const params = await searchParams;

  let weekStart = weekStartOf(today);
  if (params.start !== undefined) {
    const asked = typeof params.start === 'string' ? plannableWeek(params.start, now) : null;
    if (!asked) redirect('/week');
    weekStart = asked;
  }
  const days = weekDays(weekStart);
  const selected =
    typeof params.day === 'string' && days.includes(params.day) ? params.day : days.includes(today) ? today : weekStart;

  const week = await loadWeekForecast(db, userId, weekStart, now);
  if (week.status !== 'ok') {
    return (
      <>
        <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
          <Header weekStart={weekStart} now={now} />
          <ProfileGate missing={week.missing} />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="week" />
      </>
    );
  }

  const { forecast, energyUnit: unit, macroTargets, macroDays, fibreTarget } = week;
  const macroSummary = weekMacroSummary(macroDays, macroTargets, fibreTarget);
  const [plan, eaters, recipes, workouts, pastSessions, offerWorkoutCopy] = await Promise.all([
    loadWeekPlan(db, userId, weekStart, now),
    listEaters(db, userId),
    listRecipes(db, userId, 'logged'),
    loadWeekWorkouts(db, userId, weekStart),
    listPastSessions(db, userId, today),
    canCopyWorkouts(db, userId, weekStart, now),
  ]);
  const toCome = workoutsToCome(workouts, today);
  const withPlanned = toCome.length > 0 ? await loadForecastWith(db, userId, weekStart, now, toCome) : null;
  const weekIsEmpty = plan.every((d) => d.items.length === 0);
  const offerCopy = weekIsEmpty && (await countPlanItemsInWeek(db, userId, addDays(weekStart, -7))) > 0;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <Header weekStart={weekStart} now={now} />
        <OfflineNote />
        {offerCopy && <CopyLastWeekButton weekStart={weekStart} />}
        {offerWorkoutCopy && <CopyWorkoutsButton weekStart={weekStart} />}

        <WeekMacros summary={macroSummary} />

        <WeekDays
          key={weekStart}
          weekStart={weekStart}
          days={plan.map((d, i) => ({
            day: d.day,
            kcal: d.total?.kcal ?? null,
            workout: workouts[i].hasWorkout,
          }))}
          initial={selected}
          unit={unit}
          panels={plan.map((d, i) => (
            <DayPanel
              key={d.day}
              plan={d}
              eaters={eaters}
              recipes={recipes}
              unit={unit}
              today={today}
              weekStart={weekStart}
              days={days}
              targetIntake={forecast.days[i].goalIntake}
              minimumKcal={forecast.days[i].goalIntake < forecast.minimumKcal ? forecast.minimumKcal : null}
              proteinOnTarget={
                macroDays[i].status === 'past' &&
                macroDays[i].hasEntries &&
                onTarget('proteinG', macroDays[i].eaten.proteinG, macroTargets[i].proteinG)
              }
              workoutText={
                withPlanned &&
                plannedDayText(
                  forecast,
                  withPlanned,
                  i,
                  workouts[i].planned.filter((w) => w.status === 'planned').length,
                  unit,
                )
              }
              workouts={workouts[i]}
              pastSessions={pastSessions}
              weightKg={week.weightKg}
              drawnAt={now.getTime()}
            />
          ))}
        />

        <ForecastStrip
          forecast={forecast}
          unit={unit}
          todayIndex={todayIndex}
          withPlanned={withPlanned}
          title={weekStart === weekStartOf(today) ? undefined : formatWeekRange(weekStart)}
        />
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="week" />
    </>
  );
}
