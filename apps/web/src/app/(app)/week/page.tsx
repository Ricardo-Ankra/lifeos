import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { EnergyText } from '@/components/energy-text';
import { ForecastStrip } from '@/components/forecast-strip';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { ProfileGate } from '@/components/profile-gate';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { DayStrip } from '@/components/week/day-strip';
import { CopyLastWeekButton, OfflineNote, PlanSlot } from '@/components/week/plan-slot';
import { addDays, formatLongDay, formatWeekRange, logDayFor, weekDays, weekStartOf, type Day } from '@/domain/dates';
import { formatEnergy } from '@/domain/energy';
import { ZERO } from '@/domain/nutrition';
import { SLOTS } from '@/domain/plan';
import { listEaters } from '@/server/eaters';
import { ValidationError } from '@/server/errors';
import { checkPlanWeek, countPlanItemsInWeek, loadWeekPlan } from '@/server/plan';
import { listRecipes } from '@/server/recipes';
import { loadWeekForecast } from '@/server/week';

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
      </div>
    </header>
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
          <ProfileGate />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="week" />
      </>
    );
  }

  const { forecast, energyUnit: unit } = week;
  const [plan, eaters, recipes] = await Promise.all([
    loadWeekPlan(db, userId, weekStart, now),
    listEaters(db, userId),
    listRecipes(db, userId, 'logged'),
  ]);
  const weekIsEmpty = plan.every((d) => d.items.length === 0);
  const offerCopy = weekIsEmpty && (await countPlanItemsInWeek(db, userId, addDays(weekStart, -7))) > 0;
  const day = plan.find((d) => d.day === selected) ?? plan[0];
  const total = day.total ?? ZERO;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <Header weekStart={weekStart} now={now} />
        <OfflineNote />
        {offerCopy && <CopyLastWeekButton weekStart={weekStart} />}

        <DayStrip
          weekStart={weekStart}
          days={plan.map((d) => ({ day: d.day, kcal: d.total?.kcal ?? null }))}
          selected={selected}
          unit={unit}
        />

        <section aria-labelledby="day-title" className="flex flex-col gap-0.5 px-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="day-title" className={sectionTitle}>
              {formatLongDay(selected)}
            </h2>
            <p className="text-sm font-semibold text-muted">
              <span className="font-bold text-ink">{formatEnergy(total.kcal, unit).replace(/ (kcal|kJ)$/, '')}</span> of{' '}
              <EnergyText kcal={forecast.dailyTarget.intake} unit={unit} />
            </p>
          </div>
          <p className="text-sm font-semibold text-muted">
            P {Math.round(total.proteinG)} g · C {Math.round(total.carbsG)} g · F {Math.round(total.fatG)} g
          </p>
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
                items={day.items.filter((i) => i.slot === slot)}
                eaters={eaters}
                recipes={recipes}
                unit={unit}
                today={today}
                weekStart={weekStart}
                days={days}
                selectedDay={selected}
              />
            ))}
          </div>
        )}
        {day.alsoLogged && (
          <p className={`${noteText} -mt-2 px-1`}>
            Also logged: <EnergyText kcal={day.alsoLogged.kcal} unit={unit} />
          </p>
        )}

        <ForecastStrip
          forecast={forecast}
          unit={unit}
          todayIndex={todayIndex}
          title={weekStart === weekStartOf(today) ? undefined : formatWeekRange(weekStart)}
        />
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="week" />
    </>
  );
}
