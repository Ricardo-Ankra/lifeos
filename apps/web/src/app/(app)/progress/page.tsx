import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { CarryButton, WeighInForm } from '@/components/entry-forms';
import { dayFlagNotes, ForecastStrip } from '@/components/forecast-strip';
import { signedDeficit } from '@/components/forecast-strip-lines';
import { ProfileGate } from '@/components/profile-gate';
import { addDays, logDayFor, weekStartOf } from '@/domain/dates';
import { formatEnergy } from '@/domain/energy';
import { sevenDayAverage } from '@/domain/targets';
import { loadWeekForecast } from '@/server/week';
import { listWeighIns } from '@/server/weigh-ins';
import { removeWeighIn } from './actions';
import { WeightTrend } from './weight-trend';

const PAST_WEEKS = 4;
const TREND_DAYS = 30;

const dateLabel = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = (day: string) => dateLabel.format(new Date(`${day}T00:00:00Z`));

export default async function ProgressPage() {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const weekStart = weekStartOf(today);
  const week = await loadWeekForecast(db, userId, weekStart, now);

  const heading = <h1 className="text-2xl font-semibold">Progress</h1>;
  if (week.status !== 'ok') {
    return (
      <>
        <main className="flex flex-1 flex-col gap-4 p-4">
          {heading}
          <ProfileGate />
        </main>
        <BottomTabs active="progress" />
      </>
    );
  }

  const { forecast, energyUnit: unit, carryNote } = week;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');
  const notes = dayFlagNotes(forecast);
  const carryable = forecast.floorBinds && forecast.shortfall > 0;

  // The average for the earliest listed day looks back 6 more days.
  const firstDay = addDays(today, -(TREND_DAYS - 1));
  const weighIns = await listWeighIns(db, userId, addDays(firstDay, -6), today);
  const trend = Array.from({ length: TREND_DAYS }, (_, i) => addDays(firstDay, i)).flatMap((day) => {
    const average = sevenDayAverage(weighIns, day);
    return average === null ? [] : [{ day, average }];
  });
  const listed = weighIns.filter((w) => w.day >= firstDay).reverse();

  const pastStarts = Array.from({ length: PAST_WEEKS }, (_, i) => addDays(weekStart, -7 * (i + 1)));
  const pastWeeks = await Promise.all(pastStarts.map((start) => loadWeekForecast(db, userId, start, now)));

  return (
    <>
      <main className="flex flex-1 flex-col gap-5 p-4">
        {heading}

        <ForecastStrip forecast={forecast} unit={unit} todayIndex={todayIndex} />

        {notes.length > 0 && (
          <div className="flex flex-col gap-1 text-sm text-neutral-700">
            {notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        )}
        {carryNote && <p className="text-sm text-neutral-700">{carryNote}</p>}
        {carryable && <CarryButton amount={formatEnergy(forecast.shortfall, unit, 10).replace(/ (kcal|kJ)$/, '')} />}

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Weigh in</h2>
          <WeighInForm defaultDay={today} />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Weight trend</h2>
          <WeightTrend points={trend} />
          {listed.length === 0 ? (
            <p className="text-sm text-neutral-600">No weigh-ins in the last 30 days.</p>
          ) : (
            <ul aria-label="Weigh-ins" className="flex flex-col gap-2">
              {listed.map((w) => {
                const average = sevenDayAverage(weighIns, w.day);
                return (
                  <li key={w.id} className="flex items-center justify-between gap-2 rounded border border-neutral-300 p-3">
                    <div>
                      <p className="font-medium">
                        {shortDay(w.day)}: {w.weightKg} kg
                      </p>
                      <p className="text-sm text-neutral-600">
                        7-day average {average === null ? 'none' : `${average.toFixed(1)} kg`}
                      </p>
                    </div>
                    <form action={removeWeighIn}>
                      <input type="hidden" name="id" value={w.id} />
                      <button
                        type="submit"
                        aria-label={`Delete weigh-in of ${shortDay(w.day)}`}
                        className="min-h-11 min-w-11 rounded border border-neutral-400 px-3 text-sm"
                      >
                        Delete
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Past weeks</h2>
          <ul className="flex flex-col gap-2">
            {pastWeeks.map((result, i) => (
              <li key={pastStarts[i]} className="rounded border border-neutral-300 p-3 text-sm">
                <p className="font-medium">Week of {shortDay(pastStarts[i])}</p>
                {result.status === 'ok' ? (
                  <>
                    <p>
                      <span className="text-neutral-600">Final</span>{' '}
                      {signedDeficit(result.forecast.soFar, unit)} of {signedDeficit(result.forecast.targetDeficit, unit)}
                    </p>
                    <p>
                      <span className="text-neutral-600">Target</span>{' '}
                      {signedDeficit(result.forecast.targetDeficit, unit)} {unit === 'kj' ? 'kJ' : 'kcal'}
                    </p>
                  </>
                ) : (
                  <p className="text-neutral-600">No figures for this week.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      </main>
      <BottomTabs active="progress" />
    </>
  );
}
