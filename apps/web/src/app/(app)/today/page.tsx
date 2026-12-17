import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { EnergyText } from '@/components/energy-text';
import { FoodRow, WorkoutRow } from '@/components/entry-forms';
import { DayNoteLine, dayFlagNotes, deficitParts, ForecastStrip, WeekPill } from '@/components/forecast-strip';
import { SettingsIcon } from '@/components/icons';
import { PlannedMeals } from '@/components/planned-meals';
import { ProfileGate } from '@/components/profile-gate';
import { QuickAdd } from '@/components/quick-add';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { formatLogDay, logDayFor, weekStartOf } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import { todayDeficit, type Slot } from '@/domain/forecast';
import { joinSlots, todayPlanNotes } from '@/domain/plan';
import { listEaters } from '@/server/eaters';
import { loadWeekPlan } from '@/server/plan';
import { listFood } from '@/server/food-log';
import { listRecipes } from '@/server/recipes';
import { loadWeekForecast } from '@/server/week';
import { listWorkouts } from '@/server/workouts';

function Header({ day }: { day: string }) {
  return (
    <header className="flex items-center justify-between">
      <div>
        <h1 className={pageTitle}>Today</h1>
        <p className="text-sm font-semibold text-muted">{formatLogDay(day)}</p>
      </div>
      <Link
        href="/settings"
        aria-label="Settings"
        className="grid size-11 place-items-center rounded-full bg-panel text-ink hover:bg-sunken"
      >
        <SettingsIcon size={22} />
      </Link>
    </header>
  );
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

export default async function TodayPage() {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const week = await loadWeekForecast(db, userId, weekStartOf(today), now);

  if (week.status !== 'ok') {
    return (
      <>
        <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
          <Header day={today} />
          <ProfileGate />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="today" />
      </>
    );
  }

  const { forecast, energyUnit: unit } = week;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');
  const [food, workouts, recipes, plan, eaters] = await Promise.all([
    listFood(db, userId, today),
    listWorkouts(db, userId, today),
    listRecipes(db, userId, 'logged'),
    loadWeekPlan(db, userId, weekStartOf(today), now),
    listEaters(db, userId),
  ]);
  const plannedToday = (plan.find((d) => d.day === today)?.items ?? []).filter((i) => i.ownerEats);
  const { countedSlots, laterKcal } = todayPlanNotes(
    plannedToday.map((i) => ({ slot: i.slot, kcal: i.owner?.kcal ?? 0, status: i.status })),
    now,
  );
  // The forecast already counts planned meals whose time has passed, so Eaten follows it.
  const eaten = forecast.days[todayIndex].intake;
  const burntSoFar = forecast.days[todayIndex].burn;
  const burn = forecast.days[todayIndex].fullBurn;
  const deficit = todayDeficit(forecast, todayIndex);
  const notes = dayFlagNotes(forecast);

  // One list in the order things happened, like a statement.
  const entries = [
    ...food.map((f) => ({ kind: 'food' as const, at: f.loggedAt.getTime(), f })),
    ...workouts.map((w) => ({ kind: 'workout' as const, at: w.createdAt.getTime(), w })),
  ].sort((a, b) => a.at - b.at);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <Header day={today} />

        <div className="flex flex-col gap-5">
          <Balance
            toGo={deficit.toGo}
            target={deficit.target}
            eaten={eaten}
            burntSoFar={burntSoFar}
            burn={burn}
            unit={unit}
            countedSlots={countedSlots}
            laterKcal={laterKcal}
          />
          <WeekPill forecast={forecast} unit={unit} todayIndex={todayIndex} />
        </div>

        <QuickAdd unit={unit} defaultDay={today} recipes={recipes} />

        <PlannedMeals items={plannedToday} eaters={eaters} unit={unit} today={today} />

        <ForecastStrip forecast={forecast} unit={unit} todayIndex={todayIndex} />

        {notes.length > 0 && (
          <div className="-mt-2 flex flex-col gap-1 px-1">
            {notes.map((note) => (
              <DayNoteLine key={note.text} note={note} />
            ))}
          </div>
        )}

        <section aria-labelledby="entries-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="entries-title" className={`${sectionTitle} pb-1`}>
            Today’s entries
          </h2>
          {entries.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>Nothing logged yet. Add food or a workout and it shows here.</p>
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
