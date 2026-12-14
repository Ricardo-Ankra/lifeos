import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { EnergyText } from '@/components/energy-text';
import { AddFoodForm, AddWorkoutForm, FoodRow, WorkoutRow } from '@/components/entry-forms';
import { dayFlagNotes, ForecastStrip, remainingText } from '@/components/forecast-strip';
import { ProfileGate } from '@/components/profile-gate';
import { formatLogDay, logDayFor, weekStartOf } from '@/domain/dates';
import { listFood } from '@/server/food-log';
import { loadWeekForecast } from '@/server/week';
import { listWorkouts } from '@/server/workouts';

function Header({ day }: { day: string }) {
  return (
    <header className="flex items-center justify-between">
      <div>
        <h1 className="text-2xl font-semibold">Today</h1>
        <p className="text-sm text-neutral-600">{formatLogDay(day)}</p>
      </div>
      <Link
        href="/settings"
        aria-label="Settings"
        className="flex min-h-11 min-w-11 items-center justify-center rounded"
      >
        <span aria-hidden="true" className="text-2xl">&#9881;</span>
      </Link>
    </header>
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
        <main className="flex flex-1 flex-col gap-4 p-4">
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
  const [food, workouts] = await Promise.all([listFood(db, userId, today), listWorkouts(db, userId, today)]);
  const eaten = food.reduce((sum, f) => sum + f.kcal, 0);
  const burnt = forecast.days[todayIndex].burn;
  const remaining = forecast.dailyTarget.intake - eaten;
  const notes = dayFlagNotes(forecast);

  return (
    <>
      <main className="flex flex-1 flex-col gap-5 p-4">
        <Header day={today} />

        <section aria-label="Balance" className="rounded border border-neutral-300 p-3">
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-600">Eaten</dt>
              <dd className="text-lg font-semibold"><EnergyText kcal={eaten} unit={unit} /></dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-600">Burnt</dt>
              <dd className="text-lg font-semibold">about <EnergyText kcal={burnt} unit={unit} roundTo={10} /></dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-600">Remaining</dt>
              <dd className="text-lg font-semibold">
                {remainingText(remaining, unit)}
              </dd>
            </div>
          </dl>
        </section>

        <ForecastStrip forecast={forecast} unit={unit} todayIndex={todayIndex} />

        {notes.length > 0 && (
          <div className="flex flex-col gap-1 text-sm text-neutral-700">
            {notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Add food</h2>
          <AddFoodForm unit={unit} defaultDay={today} />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Add workout</h2>
          <AddWorkoutForm defaultDay={today} />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Food today</h2>
          {food.length === 0 ? (
            <p className="text-sm text-neutral-600">Nothing logged yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {food.map((f) => (
                <FoodRow
                  key={f.id}
                  unit={unit}
                  entry={{
                    id: f.id,
                    name: f.name,
                    kcal: f.kcal,
                    enteredUnit: f.enteredUnit,
                    enteredValue: f.enteredValue,
                    proteinG: f.proteinG,
                    carbsG: f.carbsG,
                    fatG: f.fatG,
                    day: f.day,
                  }}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Workouts today</h2>
          {workouts.length === 0 ? (
            <p className="text-sm text-neutral-600">No workouts logged yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {workouts.map((w) => (
                <WorkoutRow
                  key={w.id}
                  unit={unit}
                  entry={{ id: w.id, name: w.name, kcal: w.kcal, minutes: w.minutes, day: w.day }}
                />
              ))}
            </ul>
          )}
        </section>
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="today" />
    </>
  );
}
