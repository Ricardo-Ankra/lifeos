import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { EnergyText } from '@/components/energy-text';
import { FoodRow, WorkoutRow } from '@/components/entry-forms';
import { DayNoteLine, dayFlagNotes, deficitParts, ForecastStrip, signedDeficit, WeekPill } from '@/components/forecast-strip';
import { BackIcon, ChevronIcon, SettingsIcon } from '@/components/icons';
import { PlannedMeals } from '@/components/planned-meals';
import { ProfileGate } from '@/components/profile-gate';
import { QuickAdd } from '@/components/quick-add';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { addDays, formatLogDay, formatShortDay, logDayFor, weekStartOf, type Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import { dayOutlook, type DayResult, type Slot } from '@/domain/forecast';
import { joinSlots, todayPlanNotes } from '@/domain/plan';
import { listEaters } from '@/server/eaters';
import { ValidationError } from '@/server/errors';
import { loadWeekPlan, type DayPlan } from '@/server/plan';
import { dayString } from '@/server/schemas';
import { listFood } from '@/server/food-log';
import { listRecipes } from '@/server/recipes';
import { loadWeekForecast } from '@/server/week';
import { listWorkouts } from '@/server/workouts';

const round = 'grid size-11 place-items-center rounded-full bg-panel text-ink hover:bg-sunken';

/** Where a day opens: today has the plain address, so it stays the one saved for offline use. */
const dayHref = (day: Day, today: Day) => (day === today ? '/today' : `/today?day=${day}`);

/** Today, or a day gone by, with arrows to step through the days. Days ahead stay on the Week tab. */
function Header({ day, today }: { day: Day; today: Day }) {
  const past = day !== today;
  const label = formatLogDay(day);
  return (
    <header className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className={pageTitle}>{past ? label.split(' ')[0] : 'Today'}</h1>
        <p className="text-sm font-semibold text-muted">{past ? formatShortDay(day) : label}</p>
      </div>
      <nav aria-label="Days" className="flex shrink-0 items-center gap-2">
        <Link href={dayHref(addDays(day, -1), today)} aria-label="Previous day" className={round}>
          <BackIcon size={22} />
        </Link>
        {/* No way forward from today; the Today tab below brings any day back. */}
        {past && (
          <Link href={dayHref(addDays(day, 1), today)} aria-label="Next day" className={round}>
            <ChevronIcon size={22} />
          </Link>
        )}
        <Link href="/settings" aria-label="Settings" className={round}>
          <SettingsIcon size={22} />
        </Link>
      </nav>
    </header>
  );
}

/**
 * A day gone by, as it counts in the week: its deficit (or surplus) with what was eaten and
 * burnt beneath it. A day with nothing logged counts at the target, and says so.
 */
function PastDay({ result, target, unit }: { result: DayResult; target: number; unit: EnergyUnit }) {
  const noFood = result.flags.includes('below-minimum');
  const signed = signedDeficit(result.deficit, unit);
  const surplus = signed.startsWith('+');
  const unitName = unit === 'kj' ? 'kJ' : 'kcal';
  return (
    <section aria-label="Day total" className="pt-2">
      <dl className="flex flex-col gap-3">
        <div className="flex flex-col-reverse gap-1">
          <dt className="text-base font-semibold text-muted">{surplus ? 'Surplus for the day' : 'Deficit for the day'}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[clamp(3rem,14vw,4rem)] leading-none font-extrabold tracking-[-0.04em]">
              {signed.replace(/^[-+]/, '')}
            </span>
            <span className="text-2xl font-semibold text-muted">{unitName}</span>
          </dd>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem]">
          <div className="flex items-baseline gap-1.5">
            <dt className="font-semibold text-muted">Target deficit</dt>
            <dd className="font-bold">
              <EnergyText kcal={target} unit={unit} roundTo={10} />
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="font-semibold text-muted">Eaten</dt>
            <dd className="font-bold">
              <EnergyText kcal={noFood ? 0 : result.intake} unit={unit} />
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="font-semibold text-muted">Burnt</dt>
            <dd className="font-bold">
              <EnergyText kcal={result.fullBurn} unit={unit} roundTo={10} />
            </dd>
          </div>
        </div>
      </dl>
      {(noFood || result.flags.includes('unconfirmed')) && (
        <p className={`${noteText} pt-2`}>
          {noFood
            ? 'No food logged, so this day counts at your target.'
            : 'Includes planned meals you haven’t confirmed.'}
        </p>
      )}
    </section>
  );
}

/** The week's plan, or none for a week outside the planning window. */
async function planFor(...args: Parameters<typeof loadWeekPlan>): Promise<DayPlan[]> {
  try {
    return await loadWeekPlan(...args);
  } catch (err) {
    if (err instanceof ValidationError) return [];
    throw err;
  }
}

/**
 * The balance: one figure for how far today is from its share of the weekly deficit goal,
 * with the target, what was eaten and the burn beneath it. The burn shows both what is gone
 * so far and the whole day's estimate; the whole day's burn minus eaten is the day's
 * deficit, so the small figures add up to the big one.
 */
function Balance({
  toGo,
  target,
  eaten,
  burntSoFar,
  burn,
  unit,
  countedSlots,
  laterKcal,
}: {
  toGo: number;
  target: number;
  eaten: number;
  burntSoFar: number;
  burn: number;
  unit: EnergyUnit;
  countedSlots: Slot[];
  laterKcal: number;
}) {
  const parts = deficitParts(toGo, unit);
  return (
    <section aria-label="Balance" className="pt-2">
      <dl className="flex flex-col gap-3">
        <div className="flex flex-col-reverse gap-1">
          <dt className={`text-base font-semibold ${parts.beyond ? 'text-mint-ink' : 'text-muted'}`}>{parts.label}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2">
            {/* Past the target shows the same "about" figure; the caption beneath says which way it went. */}
            <span className={`text-2xl font-semibold ${parts.beyond ? 'text-mint-ink' : 'text-muted'}`}>about</span>
            {/* Keyed by the figure, so a new figure settles into place after logging. */}
            <span
              key={parts.figure}
              className={`animate-settle text-[clamp(3.5rem,17vw,4.5rem)] leading-none font-extrabold tracking-[-0.04em] ${
                parts.beyond ? 'text-mint-ink' : ''
              }`}
            >
              {parts.figure}
            </span>
            <span className="text-2xl font-semibold text-muted">{parts.unitName}</span>
          </dd>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem]">
          <div className="flex items-baseline gap-1.5">
            <dt className="font-semibold text-muted">Target deficit</dt>
            <dd className="font-bold">
              <EnergyText kcal={target} unit={unit} roundTo={10} />
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="font-semibold text-muted">Eaten</dt>
            <dd className="font-bold">
              <EnergyText kcal={eaten} unit={unit} />
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="font-semibold text-muted">Burnt</dt>
            <dd>
              <EnergyText kcal={burntSoFar} unit={unit} roundTo={10} className="font-bold" />
              <span className="font-semibold text-muted"> so far, and expecting </span>
              <EnergyText kcal={burn} unit={unit} roundTo={10} className="font-bold" />
              <span className="font-semibold text-muted"> for today</span>
            </dd>
          </div>
        </div>
      </dl>
      {(countedSlots.length > 0 || laterKcal > 0) && (
        <div className="flex flex-col gap-0.5 pt-2">
          {countedSlots.length > 0 && (
            <p className={noteText}>Includes {joinSlots(countedSlots)}, planned and not yet confirmed.</p>
          )}
          {laterKcal > 0 && (
            <p className={noteText}>
              Planned later: <EnergyText kcal={laterKcal} unit={unit} />
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ day?: string | string[] }> }) {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const asked = (await searchParams).day;
  let day: Day = today;
  if (asked !== undefined) {
    // Only a real day gone by; today and days ahead belong at the plain address.
    if (typeof asked !== 'string' || !dayString.safeParse(asked).success || asked >= today) redirect('/today');
    day = asked;
  }
  const past = day !== today;
  const weekStart = weekStartOf(day);
  const week = await loadWeekForecast(db, userId, weekStart, now);

  if (week.status !== 'ok') {
    return (
      <>
        <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
          <Header day={day} today={today} />
          <ProfileGate />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="today" />
      </>
    );
  }

  const { forecast, energyUnit: unit } = week;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');
  const dayIndex = forecast.days.findIndex((d) => d.day === day);
  const [food, workouts, recipes, plan, eaters] = await Promise.all([
    listFood(db, userId, day),
    listWorkouts(db, userId, day),
    listRecipes(db, userId, 'logged'),
    planFor(db, userId, weekStart, now),
    listEaters(db, userId),
  ]);
  const plannedToday = (plan.find((d) => d.day === day)?.items ?? []).filter((i) => i.ownerEats);
  const { countedSlots, laterKcal } = todayPlanNotes(
    plannedToday.map((i) => ({ slot: i.slot, kcal: i.owner?.kcal ?? 0, status: i.status })),
    now,
  );
  const notes = past ? [] : dayFlagNotes(forecast);
  const outlook = past ? null : dayOutlook(forecast, todayIndex);

  // One list in the order things happened, like a statement.
  const entries = [
    ...food.map((f) => ({ kind: 'food' as const, at: f.loggedAt.getTime(), f })),
    ...workouts.map((w) => ({ kind: 'workout' as const, at: w.createdAt.getTime(), w })),
  ].sort((a, b) => a.at - b.at);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <Header day={day} today={today} />

        {outlook === null ? (
          <PastDay result={forecast.days[dayIndex]} target={forecast.targetDeficit / 7} unit={unit} />
        ) : (
          <div className="flex flex-col gap-5">
            <Balance
              toGo={outlook.target - outlook.deficit}
              target={outlook.target}
              // The forecast already counts planned meals whose time has passed, so Eaten follows it.
              eaten={forecast.days[todayIndex].intake}
              burntSoFar={forecast.days[todayIndex].burn}
              burn={forecast.days[todayIndex].fullBurn}
              unit={unit}
              countedSlots={countedSlots}
              laterKcal={laterKcal}
            />
            <WeekPill forecast={forecast} unit={unit} todayIndex={todayIndex} />
          </div>
        )}

        {/* Keyed by day, so an open form never carries one day's choice into another. */}
        <QuickAdd key={day} unit={unit} defaultDay={day} recipes={recipes} eatOut={!past} />

        <PlannedMeals items={plannedToday} eaters={eaters} unit={unit} today={today} />

        <ForecastStrip
          forecast={forecast}
          unit={unit}
          todayIndex={todayIndex}
          selectedDay={day}
          title={weekStart === weekStartOf(today) ? 'This week' : `Week of ${formatShortDay(weekStart)}`}
        />

        {notes.length > 0 && (
          <div className="-mt-2 flex flex-col gap-1 px-1">
            {notes.map((note) => (
              <DayNoteLine key={note.text} note={note} />
            ))}
          </div>
        )}

        <section aria-labelledby="entries-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="entries-title" className={`${sectionTitle} pb-1`}>
            {past ? `${formatLogDay(day).split(' ')[0]}’s entries` : 'Today’s entries'}
          </h2>
          {entries.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>
              {past ? 'Nothing logged on this day.' : 'Nothing logged yet.'} Add food or a workout and it shows here.
            </p>
          ) : (
            <ul>
              {entries.map((e) =>
                e.kind === 'food' ? (
                  <FoodRow
                    key={e.f.id}
                    unit={unit}
                    entry={{
                      id: e.f.id,
                      name: e.f.name,
                      kcal: e.f.kcal,
                      enteredUnit: e.f.enteredUnit,
                      enteredValue: e.f.enteredValue,
                      proteinG: e.f.proteinG,
                      carbsG: e.f.carbsG,
                      fatG: e.f.fatG,
                      day: e.f.day,
                      loggedAt: e.f.loggedAt.toISOString(),
                      isEstimate: e.f.isEstimate,
                      sourceNote: e.f.sourceNote,
                    }}
                  />
                ) : (
                  <WorkoutRow
                    key={e.w.id}
                    unit={unit}
                    entry={{
                      id: e.w.id,
                      name: e.w.name,
                      kcal: e.w.kcal,
                      minutes: e.w.minutes,
                      isEstimate: e.w.isEstimate,
                      activity: e.w.activity,
                      day: e.w.day,
                      loggedAt: e.w.createdAt.toISOString(),
                    }}
                  />
                ),
              )}
            </ul>
          )}
        </section>
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="today" />
    </>
  );
}
