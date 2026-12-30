import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { todayConsistencyText } from '@/components/consistency-text';
import { dayArrows, dayHref } from '@/components/day-arrows';
import { DayRatingPicker } from '@/components/day-rating';
import { DayWatch } from '@/components/day-watch';
import { EnergyText } from '@/components/energy-text';
import { FoodRow, WorkoutRow } from '@/components/entry-forms';
import { workoutTime } from '@/components/entry-state';
import {
  DayNoteLine,
  dayFlagNotes,
  dayHeadline,
  ForecastStrip,
  pastDayHeadline,
  pastDayNote,
  pastDayTarget,
  WeekPill,
} from '@/components/forecast-strip';
import { GymStatus } from '@/components/gym/gym-status';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { SettingsLink } from '@/components/settings-link';
import { MacroPanel } from '@/components/macro-panel';
import { PlannedMeals } from '@/components/planned-meals';
import { ProfileGate } from '@/components/profile-gate';
import { QuickAdd } from '@/components/quick-add';
import { SavedCopyNote } from '@/components/saved-copy-note';
import { SuggestPanel } from '@/components/suggest-panel';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { PlannedWorkouts } from '@/components/workouts/planned-today';
import { consistencyOf } from '@/domain/consistency';
import { formatLogDay, formatShortDay, logDayFor, weekStartOf, type Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import { dayOutlook, type DayOutlook, type DayResult, type Slot, type WeekForecast } from '@/domain/forecast';
import { joinSlots, todayPlanNotes } from '@/domain/plan';
import { defaultInsteadOf } from '@/domain/suggest';
import { loadTrainingRecord } from '@/server/consistency';
import { listEaters } from '@/server/eaters';
import { ValidationError } from '@/server/errors';
import { loadWeekPlan, type DayPlan } from '@/server/plan';
import { loadWeekWorkouts } from '@/server/planned-workouts';
import { insteadChoices } from '@/server/suggest';
import { dayString } from '@/server/schemas';
import { listFood } from '@/server/food-log';
import { listRecipes } from '@/server/recipes';
import { loadWeekForecast } from '@/server/week';
import { listWorkouts } from '@/server/workouts';

const arrowPill =
  'inline-flex min-h-11 items-center gap-1 rounded-full bg-panel px-4 text-[0.9375rem] font-bold text-ink hover:bg-sunken';

/** Today, or a day gone by, with arrows to step through the days. Days ahead stay on the Week tab. */
function Header({ day, today }: { day: Day; today: Day }) {
  const past = day !== today;
  const label = formatLogDay(day);
  const { back, forward } = dayArrows(day, today);
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className={pageTitle}>{past ? label.split(' ')[0] : 'Today'}</h1>
          <p className="text-sm font-semibold text-muted">{past ? formatShortDay(day) : label}</p>
        </div>
        <SettingsLink from="today" />
      </div>
      <nav aria-label="Days" className="flex items-center justify-between gap-3">
        <Link href={dayHref(back.day, today)} aria-label={back.label} className={arrowPill}>
          <BackIcon size={20} />
          {back.text}
        </Link>
        {/* No way forward from today; the Today tab below brings any day back. */}
        {forward !== null && (
          <Link href={dayHref(forward.day, today)} aria-label={forward.label} className={arrowPill}>
            {forward.text}
            <ChevronIcon size={20} />
          </Link>
        )}
      </nav>
    </header>
  );
}

const bigFigure = 'inline-block text-[clamp(3rem,14vw,4rem)] leading-none font-extrabold tracking-[-0.04em]';
const bigWords = 'text-2xl leading-8 font-semibold text-muted';

/**
 * A headline set large: the leading figure big and the words after it smaller, such as
 * "550" and "kcal deficit today". A headline with no figure ("No deficit today") is all big.
 * Keyed by the whole headline, so a new figure settles into place after logging.
 */
function BigLine({ text, className = '' }: { text: string; className?: string }) {
  const parts = /^([\d,]+) (.+)$/.exec(text);
  return (
    <p className={className}>
      <span key={text} className={`animate-settle ${bigFigure}`}>
        {parts ? parts[1] : text}
      </span>
      {parts && <span className={bigWords}> {parts[2]}</span>}
    </p>
  );
}

/** The day's Eaten and Burnt figures, side by side. */
function DayFigures({ children }: { children: ReactNode }) {
  return <dl className="flex flex-wrap gap-x-5 gap-y-1 pt-3 text-[0.9375rem]">{children}</dl>;
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="font-semibold text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * A day gone by, as it counts in the week: its deficit, surplus or balance with what was
 * logged and burnt beneath it, a note when it counts at something else, and the owner's rating.
 */
function PastDay({
  result,
  forecast,
  unit,
}: {
  result: DayResult;
  forecast: WeekForecast;
  unit: EnergyUnit;
}) {
  const { text, warn } = pastDayHeadline(result, forecast, unit);
  const target = pastDayTarget(forecast);
  const note = pastDayNote(result, forecast, unit);
  return (
    <section aria-label="Day total" className="pt-2">
      <BigLine text={text} className={warn ? 'text-coral-ink' : ''} />
      <DayFigures>
        {target !== null && (
          <Figure label={target.label}>
            <EnergyText kcal={target.kcal} unit={unit} roundTo={10} className="font-bold" />
          </Figure>
        )}
        <Figure label="Eaten">
          <EnergyText kcal={result.committed} unit={unit} className="font-bold" />
        </Figure>
        <Figure label="Burnt">
          <EnergyText kcal={result.fullBurn} unit={unit} roundTo={10} className="font-bold" />
        </Figure>
      </DayFigures>
      {note !== null && <p className={`${noteText} pt-2`}>{note}</p>}
      <div className="pt-5">
        {/* Keyed by day, so an error on one day never shows on the next. */}
        <DayRatingPicker
          key={result.day}
          day={result.day}
          rating={result.rating ?? 'normal'}
          hasLog={result.committed > 0}
          unit={unit}
        />
      </div>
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
 * The balance (spec 4.1): the deficit today is set to make against its share of the week's
 * target, the room left to eat and stay on target, and, when the goal asks for less than the
 * minimum, what a workout would cover. What was eaten and the burn sit beneath; the burn shows
 * both what is gone so far and the whole day's estimate.
 */
function Balance({
  outlook,
  eaten,
  burntSoFar,
  burn,
  unit,
  countedSlots,
  laterKcal,
}: {
  outlook: DayOutlook;
  eaten: number;
  burntSoFar: number;
  burn: number;
  unit: EnergyUnit;
  countedSlots: Slot[];
  laterKcal: number;
}) {
  const h = dayHeadline(outlook, unit);
  const good = h.tone === 'ahead' || h.tone === 'on';
  return (
    <section aria-label="Balance" className="pt-2">
      <BigLine text={h.headline} />
      <p className={`pt-2 text-base font-semibold ${good ? 'text-mint-ink' : 'text-coral-ink'}`}>{h.detail}</p>
      <p className="pt-1 text-[0.9375rem] font-bold">{h.room}</p>
      {h.light !== null && <p className={`${noteText} pt-1`}>{h.light}</p>}
      {h.guard !== null && <p className={`${noteText} pt-1`}>{h.guard}</p>}
      <DayFigures>
        <Figure label="Eaten">
          <EnergyText kcal={eaten} unit={unit} className="font-bold" />
        </Figure>
        <Figure label="Burnt">
          <EnergyText kcal={burntSoFar} unit={unit} roundTo={10} className="font-bold" />
          <span className="font-semibold text-muted"> so far, and expecting </span>
          <EnergyText kcal={burn} unit={unit} roundTo={10} className="font-bold" />
          <span className="font-semibold text-muted"> for today</span>
        </Figure>
      </DayFigures>
      {(countedSlots.length > 0 || laterKcal > 0) && (
        <div className="flex flex-col gap-0.5 pt-2">
          {countedSlots.length > 0 && (
            <p className={noteText}>Includes {joinSlots(countedSlots)}, planned and not yet confirmed.</p>
          )}
          {laterKcal > 0 && (
            <p className={noteText}>
              Planned later: <EnergyText kcal={laterKcal} unit={unit} />, already taken off what’s left.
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
  const renderedAt = now.toISOString();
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
          <ProfileGate missing={week.missing} />
          <GymStatus />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="today" />
      </>
    );
  }

  const { forecast, energyUnit: unit } = week;
  const todayIndex = forecast.days.findIndex((d) => d.status === 'today');
  const dayIndex = forecast.days.findIndex((d) => d.day === day);
  const [food, workouts, recipes, plan, weekWorkouts, eaters, training] = await Promise.all([
    listFood(db, userId, day),
    listWorkouts(db, userId, day),
    listRecipes(db, userId, 'logged'),
    planFor(db, userId, weekStart, now),
    loadWeekWorkouts(db, userId, weekStart),
    listEaters(db, userId),
    past ? null : loadTrainingRecord(db, userId),
  ]);
  const consistency = training && todayConsistencyText(consistencyOf(training, today));
  const plannedToday = (plan.find((d) => d.day === day)?.items ?? []).filter((i) => i.ownerEats);
  const { countedSlots, laterKcal } = todayPlanNotes(
    plannedToday.map((i) => ({ slot: i.slot, kcal: i.owner?.kcal ?? 0, status: i.status })),
    now,
  );
  // A past day never suggests, and its week may not hold today at all.
  const todayCommitted = past ? null : week.macroDays[todayIndex].committed;
  const todayTotal = forecast.days[todayIndex];
  // On maintenance and gain a workout raises what today can eat, so that counts as well as the food.
  const aimKey = todayCommitted
    ? [todayTotal.goalIntake, todayTotal.committed, todayCommitted.proteinG, todayCommitted.fatG, todayCommitted.carbsG]
        .map((n) => Math.round(n * 10) / 10)
        .join('|')
    : '';
  const todayPlan = plan.find((d) => d.day === today);
  const suggestChoices = past || !todayPlan ? [] : insteadChoices(todayPlan);
  const notes = past ? [] : dayFlagNotes(forecast);
  const outlook = past ? null : dayOutlook(forecast, todayIndex);

  // One list in the order things happened, like a statement.
  const entries = [
    ...food.map((f) => ({ kind: 'food' as const, at: f.loggedAt.getTime(), f })),
    ...workouts.map((w) => ({ kind: 'workout' as const, at: (workoutTime(w) ?? w.createdAt).getTime(), w })),
  ].sort((a, b) => a.at - b.at);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <Header day={day} today={today} />
        {!past && <SavedCopyNote renderedAt={renderedAt} />}

        {outlook === null ? (
          <PastDay
            result={forecast.days[dayIndex]}
            forecast={forecast}
            unit={unit}
          />
        ) : (
          <div className="flex flex-col gap-5">
            <Balance
              outlook={outlook}
              // The forecast already counts planned meals whose time has passed, so Eaten follows it.
              eaten={forecast.days[todayIndex].intake}
              burntSoFar={forecast.days[todayIndex].burn}
              burn={forecast.days[todayIndex].fullBurn}
              unit={unit}
              countedSlots={countedSlots}
              laterKcal={laterKcal}
            />
            <div className="flex flex-col gap-2">
              <WeekPill forecast={forecast} unit={unit} todayIndex={todayIndex} />
              {consistency && <p className={noteText}>{consistency}</p>}
            </div>
          </div>
        )}

        <MacroPanel
          eaten={week.macroDays[past ? dayIndex : todayIndex].eaten}
          target={week.macroTargets[past ? dayIndex : todayIndex]}
          fibre={week.macroDays[past ? dayIndex : todayIndex].fibre}
          fibreTarget={week.fibreTarget}
          kcalWithoutMacros={week.macroDays[past ? dayIndex : todayIndex].kcalWithoutMacros}
          unit={unit}
        >
          {outlook !== null && (
            <SuggestPanel
              choices={suggestChoices}
              defaultInstead={defaultInsteadOf(suggestChoices, now)}
              unit={unit}
              room={dayHeadline(outlook, unit).room}
              today={today}
              aimKey={aimKey}
            />
          )}
        </MacroPanel>

        <GymStatus />

        {/* Keyed by day, so an open form never carries one day's choice into another. Today keeps its key
            when a saved copy of an earlier day is refreshed, so that does not clear what is typed. */}
        <QuickAdd key={past ? day : 'today'} unit={unit} defaultDay={day} recipes={recipes} room={outlook === null ? null : dayHeadline(outlook, unit).room} isToday={!past} />

        <PlannedMeals items={plannedToday} eaters={eaters} unit={unit} today={today} />

        <PlannedWorkouts
          items={weekWorkouts.find((d) => d.day === day)?.planned ?? []}
          unit={unit}
          today={today}
          drawnAt={now.getTime()}
          offlineNote={plannedToday.length === 0}
        />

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
                      fibreG: e.f.fibreG,
                      day: e.f.day,
                      loggedAt: e.f.loggedAt.toISOString(),
                      isEstimate: e.f.isEstimate,
                      sourceNote: e.f.sourceNote,
                      lines: e.f.lines,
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
                      at: workoutTime(e.w)?.toISOString() ?? null,
                      gymSessionId: e.w.gymSessionId,
                      timed: e.w.timed,
                    }}
                  />
                ),
              )}
            </ul>
          )}
        </section>
      </main>
      <DayWatch renderedDay={today} renderedAt={renderedAt} />
      <BottomTabs active="today" />
    </>
  );
}
