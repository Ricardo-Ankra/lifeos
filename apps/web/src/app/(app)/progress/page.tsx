import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { CheckInCard } from '@/components/check-in-card';
import { checkInText } from '@/components/check-in-text';
import { ConsistencyPanel } from '@/components/consistency-panel';
import { countText, pastWeekCountText, runText } from '@/components/consistency-text';
import { DayWatch } from '@/components/day-watch';
import { CarryButton, CarryToggle, WeighInForm } from '@/components/entry-forms';
import { carryOffer, DayNoteLine, dayFlagNotes, ForecastStrip, pastWeekText } from '@/components/forecast-strip';
import { GoalCard } from '@/components/goal-card';
import { goalCardText } from '@/components/goal-text';
import { ChevronIcon, TrashIcon } from '@/components/icons';
import { SettingsLink } from '@/components/settings-link';
import { ProfileGate } from '@/components/profile-gate';
import { TimeRows } from '@/components/timed/time-rows';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { weighInText } from '@/components/weigh-in-text';
import { consistencyOf, weekCount } from '@/domain/consistency';
import { addDays, logDayFor, weekStartOf } from '@/domain/dates';
import { sevenDayAverage } from '@/domain/targets';
import { formatEnergy } from '@/domain/energy';
import { bestDayText, bestText } from '@/domain/strength-text';
import { shortTimes, timesRows } from '@/domain/timed';
import { loadCheckIn } from '@/server/check-ins';
import { loadTrainingRecord } from '@/server/consistency';
import { listStrength } from '@/server/gym-book';
import { listTimes } from '@/server/timed';
import { carryInto, loadWeekForecast } from '@/server/week';
import { listWeighIns } from '@/server/weigh-ins';
import { removeWeighIn } from './actions';
import { WeightTrend } from './weight-trend';

const PAST_WEEKS = 4;
const TREND_DAYS = 30;
/** Before any weigh-in there could be. */
const FIRST_DAY = '1900-01-01';
const STRENGTH_ROWS = 5;

const dateLabel = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = (day: string) => dateLabel.format(new Date(`${day}T00:00:00Z`));

export default async function ProgressPage() {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const weekStart = weekStartOf(today);
  const week = await loadWeekForecast(db, userId, weekStart, now);

  const header = (
    <header className="flex min-h-11 items-center justify-between gap-3">
      <h1 className={pageTitle}>Progress</h1>
      <SettingsLink from="progress" />
    </header>
  );
  if (week.status !== 'ok') {
    return (
      <>
        <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
          {header}
          <ProfileGate missing={week.missing} />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="progress" />
      </>
    );
  }

  const { forecast, energyUnit: unit, carryNote, carryInKcal, undoneCarryKcal } = week;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');
  const notes = dayFlagNotes(forecast);
  const nextWeek = addDays(weekStart, 7);
  // Only a fat-loss goal carries; anything stored waits for a change back.
  const carriedOut = week.goal.kind === 'fat_loss' ? await carryInto(db, userId, nextWeek) : { kcal: 0, on: false };
  const offer = carryOffer(forecast, carryInKcal, week.carryLimitKcal, unit);
  // Once carried (even if undone), the button shows only if the figure has since changed.
  const showOffer = offer !== null && !(carriedOut.kcal > 0 && offer.carriedKcal === carriedOut.kcal);
  const amount = (kcal: number) => formatEnergy(kcal, unit, 10);
  const carriedIn = carryInKcal > 0 || undoneCarryKcal > 0;

  // Every weigh-in, for the goal card; the trend and the list keep to the last 30 days.
  const firstDay = addDays(today, -(TREND_DAYS - 1));
  const weighIns = await listWeighIns(db, userId, FIRST_DAY, today);
  const trend = Array.from({ length: TREND_DAYS }, (_, i) => addDays(firstDay, i)).flatMap((day) => {
    const average = sevenDayAverage(weighIns, day);
    return average === null ? [] : [{ day, average }];
  });
  const listed = weighIns.filter((w) => w.day >= firstDay).reverse();
  const latest = trend.at(-1);

  const pastStarts = Array.from({ length: PAST_WEEKS }, (_, i) => addDays(weekStart, -7 * (i + 1)));
  const [pastWeeks, checkIn, exercises, training, times] = await Promise.all([
    Promise.all(pastStarts.map((start) => loadWeekForecast(db, userId, start, now))),
    loadCheckIn(db, userId, now),
    listStrength(db, userId, today),
    loadTrainingRecord(db, userId),
    listTimes(db, userId, today),
  ]);
  const strength = exercises.slice(0, STRENGTH_ROWS);
  const consistency = consistencyOf(training, today);
  const timeBests = shortTimes(timesRows(times));

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        {header}

        <ForecastStrip forecast={forecast} unit={unit} todayIndex={todayIndex} showStatus />

        {(notes.length > 0 || carryNote || carriedIn || carriedOut.kcal > 0 || showOffer) && (
          <div className="-mt-2 flex flex-col gap-3 px-1">
            {notes.map((note) => (
              <DayNoteLine key={note.text} note={note} />
            ))}
            {carriedIn && (
              <CarryToggle
                weekStart={weekStart}
                on={carryInKcal > 0}
                text={
                  carryInKcal > 0
                    ? `This week's target includes ${amount(carryInKcal)} carried in from last week.`
                    : `You undid the ${amount(undoneCarryKcal)} carried in from last week.`
                }
              />
            )}
            {carryNote && <p className={noteText}>{carryNote}</p>}
            {carriedOut.kcal > 0 && (
              <CarryToggle
                weekStart={nextWeek}
                on={carriedOut.on}
                text={
                  carriedOut.on
                    ? `${amount(carriedOut.kcal)} carried into next week.`
                    : `You undid carrying ${amount(carriedOut.kcal)} into next week.`
                }
              />
            )}
            {showOffer && offer && <CarryButton amount={offer.label} weekStart={weekStart} />}
          </div>
        )}

        <GoalCard text={goalCardText(week.goal, weighIns, week.weightKg, today, checkIn?.checkIn.kind)} />
        <CheckInCard shown={checkIn && { text: checkInText(checkIn.checkIn, unit), key: checkIn.key }} on="progress" />

        <section aria-labelledby="weight-title" className={`${panel} flex flex-col gap-5 p-5`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="weight-title" className={sectionTitle}>
              Weight
            </h2>
            {latest && (
              <p className="text-sm font-semibold text-muted">
                7-day average <span className="font-bold text-ink">{latest.average.toFixed(1)} kg</span>
              </p>
            )}
          </div>
          <WeightTrend points={trend} />
          <WeighInForm defaultDay={today} />
        </section>

        <ConsistencyPanel count={countText(consistency)} run={runText(consistency)} perWeek={consistency.target} />

        <section aria-labelledby="strength-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="strength-title" className={`${sectionTitle} pb-1`}>
            Strength
          </h2>
          {strength.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>Log a gym session and your bests show here.</p>
          ) : (
            <ul aria-label="Bests">
              {strength.map(({ id, name, main }) => {
                const { figure, label } = bestText(main.kind, main.best);
                return (
                  <li key={id} className="border-t border-line first:border-t-0">
                    <Link
                      href={`/progress/exercises/${id}`}
                      className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ground"
                    >
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        <span className="block text-[0.9375rem] leading-5 font-bold">{name}</span>
                        <span className="block text-xs font-semibold text-muted">
                          {label} · {bestDayText(main.best.day, today)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[0.9375rem] font-bold">{figure}</span>
                      <ChevronIcon size={16} className="shrink-0 text-muted" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-line">
            <Link
              href="/progress/exercises"
              className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-2xl px-2 text-sm font-bold hover:bg-ground"
            >
              All exercises
              <ChevronIcon size={16} className="shrink-0 text-muted" />
            </Link>
          </div>
        </section>

        <section aria-labelledby="times-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="times-title" className={`${sectionTitle} pb-1`}>
            Runs and Hyrox
          </h2>
          {timeBests.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>Log a run or a Hyrox session and your best times show here.</p>
          ) : (
            <TimeRows label="Best times" rows={timeBests} today={today} />
          )}
          <div className="border-t border-line">
            <Link
              href="/progress/times"
              className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-2xl px-2 text-sm font-bold hover:bg-ground"
            >
              All runs and Hyrox
              <ChevronIcon size={16} className="shrink-0 text-muted" />
            </Link>
          </div>
        </section>

        <section aria-labelledby="weigh-ins-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="weigh-ins-title" className={`${sectionTitle} pb-1`}>
            Weigh-ins
          </h2>
          {listed.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>No weigh-ins in the last 30 days.</p>
          ) : (
            <ul aria-label="Weigh-ins">
              {listed.map((w) => {
                const average = sevenDayAverage(weighIns, w.day);
                return (
                  <li key={w.id} className="flex min-h-16 items-center gap-3 border-t border-line first:border-t-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.9375rem] font-bold">
                        {shortDay(w.day)}: {weighInText(w)}
                      </p>
                      <p className="text-xs font-semibold text-muted">
                        7-day average {average === null ? 'none' : `${average.toFixed(1)} kg`}
                      </p>
                    </div>
                    <form action={removeWeighIn}>
                      <input type="hidden" name="id" value={w.id} />
                      <button
                        type="submit"
                        aria-label={`Delete weigh-in of ${shortDay(w.day)}`}
                        className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-danger-soft hover:text-danger"
                      >
                        <TrashIcon size={18} />
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="past-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="past-title" className={`${sectionTitle} pb-1`}>
            Past weeks
          </h2>
          <ul>
            {pastWeeks.map((result, i) => {
              const workouts = pastWeekCountText(weekCount(training, pastStarts[i], today));
              return (
                <li
                  key={pastStarts[i]}
                  className="flex min-h-14 items-center justify-between gap-4 border-t border-line py-3 first:border-t-0"
                >
                  <p className="shrink-0 text-[0.9375rem] font-bold">Week of {shortDay(pastStarts[i])}</p>
                  <div className="text-right text-sm font-semibold text-muted">
                    <p>
                      {result.status === 'ok' ? pastWeekText(result.forecast, unit) : 'No figures for this week.'}
                    </p>
                    {workouts !== null && <p>{workouts}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="progress" />
    </>
  );
}
