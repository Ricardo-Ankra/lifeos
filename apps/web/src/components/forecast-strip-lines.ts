import { OVER_BURN_KCAL, RATING_LABELS, reachesMinimum } from '@/domain/day-rating';
import { formatEnergy, formatEnergyNumber, roundedEnergy, type EnergyUnit } from '@/domain/energy';
import { splitShortfall, type DayOutlook, type DayResult, type WeekForecast } from '@/domain/forecast';
import {
  balanceDayHeadline,
  balanceFinalText,
  balancePastDay,
  balanceProjectedText,
  balanceStatus,
  balanceStripLines,
  hasBalance,
  isDone,
} from './balance-text';
import { figure, STRIP_GAP, unitNameOf, withUnit } from './figure-text';

export { STRIP_GAP };

export type StripLine = { label: string; text: string };

const GAP = STRIP_GAP;

/**
 * A deficit as a positive figure rounded to 10 in the owner's unit, without the unit. `over`
 * when the rounded figure is below zero: a surplus, shown with the word "over", never a minus.
 */
export function deficitAmount(kcal: number, unit: EnergyUnit): { figure: string; over: boolean } {
  return { figure: figure(kcal, unit), over: roundedEnergy(kcal, unit, 10) < 0 };
}

/** "3,900 deficit", or "200 over" for a surplus. */
function deficitText(kcal: number, unit: EnergyUnit): string {
  const a = deficitAmount(kcal, unit);
  return a.over ? `${a.figure} over` : `${a.figure} deficit`;
}

/** A week's figure against its target: "3,880 of 7,700 deficit", or "200 over, against 7,700 deficit". */
function againstTarget(kcal: number, targetKcal: number, unit: EnergyUnit): string {
  const a = deficitAmount(kcal, unit);
  const target = figure(targetKcal, unit);
  return a.over ? `${a.figure} over, against ${target} deficit` : `${a.figure} of ${target} deficit`;
}

const grouped = new Intl.NumberFormat('en-US');

function gapText(gap: number, unit: EnergyUnit): string {
  const n = figure(gap, unit);
  if (Math.abs(gap) < 50 || n === '0') return 'on pace';
  return gap < 0 ? `${n} ahead` : `${n} behind`;
}

const weekPosition = (f: WeekForecast, todayIndex: number) =>
  todayIndex >= 0 ? `Day ${todayIndex + 1} of 7` : isDone(f) ? 'Week done' : 'Week ahead';

function daysText(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/**
 * The strip lines, the target first (spec 7.2). `todayIndex` is the position of today in the
 * week, or -1 for a week with no today (past or future). Fat loss always has three.
 */
export function forecastStripLines(f: WeekForecast, unit: EnergyUnit, todayIndex: number): StripLine[] {
  const isPast = isDone(f);
  const header = weekPosition(f, todayIndex);
  if (hasBalance(f)) return balanceStripLines(f, unit, header);

  let third: StripLine;
  if (isPast) {
    third = { label: 'Final', text: againstTarget(f.soFar, f.targetDeficit, unit) };
  } else if (f.perDayNeeded === null || f.recommendedIntake === null) {
    const short = figure(f.shortfall, unit) === '0' ? '' : `, ${withUnit(f.shortfall, unit)} short`;
    third = { label: 'To finish', text: `The week closes tonight${short}.` };
  } else if (f.floorBinds) {
    third = {
      label: 'To finish',
      text: `eat ${withUnit(f.recommendedIntake, unit)} a day (your minimum). That leaves ${withUnit(f.shortfall, unit)} short this week.`,
    };
  } else if (f.perDayNeeded <= 0) {
    third = {
      label: 'To finish',
      text: `Eat about ${withUnit(f.recommendedIntake, unit)} a day and you'll still hit the target.`,
    };
  } else {
    third = {
      label: 'To finish',
      text: `${deficitText(f.perDayNeeded, unit)} a day for ${daysText(f.daysToFinish)}${GAP}(eat about ${withUnit(f.recommendedIntake, unit)} a day)`,
    };
  }

  return [
    { label: 'This week', text: `Target deficit ${withUnit(f.targetDeficit, unit)}${GAP}${header}` },
    {
      label: 'So far',
      text: `${deficitText(f.soFar, unit)}${GAP}(pace ${figure(f.pace, unit)}) · ${gapText(f.gap, unit)}`,
    },
    third,
  ];
}

/**
 * Where the week lands if the rest goes as planned: days ahead count their planned meals,
 * or the daily target where nothing is planned. Left out once under half a day is left.
 */
export function projectedLine(f: WeekForecast, unit: EnergyUnit): StripLine | null {
  if (f.remainingDays < 0.5) return null;
  if (hasBalance(f)) return { label: 'Projected', text: balanceProjectedText(f, unit) };
  return { label: 'Projected', text: againstTarget(f.projected, f.targetDeficit, unit) };
}

/** How much more the day may eat once its workouts to come are logged. Only for a week with a balance. */
const moreToEat = (f: WeekForecast, withPlanned: WeekForecast, dayIndex: number) =>
  withPlanned.days[dayIndex].goalIntake - f.days[dayIndex].goalIntake;

/**
 * Under Projected: what the week would come to with its workouts to come done. `withPlanned` is
 * the forecast with them added. Fat loss says where the week would land; maintenance and gain
 * say how much more there would be to eat. Null without Projected, or with nothing to add.
 */
export function plannedLine(f: WeekForecast, withPlanned: WeekForecast, unit: EnergyUnit): StripLine | null {
  const projected = projectedLine(f, unit);
  if (!projected) return null;
  const label = 'With your planned workouts';
  if (hasBalance(f)) {
    const more = f.days.reduce((total, _, i) => total + moreToEat(f, withPlanned, i), 0);
    if (figure(more, unit) === '0') return null;
    return { label, text: `about ${withUnit(more, unit)} more to eat this week` };
  }
  const text = againstTarget(withPlanned.projected, withPlanned.targetDeficit, unit);
  return text === projected.text ? null : { label, text };
}

/**
 * Under a day's target on maintenance and gain: what its workouts to come would add to it.
 * `workouts` is how many the day still has.
 */
export function plannedDayText(
  f: WeekForecast,
  withPlanned: WeekForecast,
  dayIndex: number,
  workouts: number,
  unit: EnergyUnit,
): string | null {
  if (!hasBalance(f) || workouts === 0) return null;
  const more = moreToEat(f, withPlanned, dayIndex);
  if (figure(more, unit) === '0') return null;
  const done = workouts === 1 ? 'your workout is done' : 'your workouts are done';
  return `About ${withUnit(more, unit)} more to eat once ${done}`;
}

/** Whether a light day rated As logged counts at the minimum (always, but for fat loss) or at a target above it. */
const countsAtMinimum = (f: WeekForecast) => hasBalance(f) || f.minimumKcal > f.goalIntake;

/** What a day with too little logged counts as: "counts as no deficit", or "counts at your burn". */
const assumedAs = (f: WeekForecast) => (hasBalance(f) ? 'at your burn' : 'as no deficit');

/**
 * The result line for a finished week on Progress. Missed days count as no deficit, so a week
 * with no food at all and no day rated has no real final figure.
 */
export function pastWeekText(f: WeekForecast, unit: EnergyUnit): string {
  if (f.days.every((d) => d.committed === 0 && !d.ratedByOwner)) return 'No food logged';
  const counted = f.days.filter((d) => d.flags.includes('assumed')).length;
  const final = `Final ${hasBalance(f) ? balanceFinalText(f, unit) : againstTarget(f.soFar, f.targetDeficit, unit)}`;
  if (counted === 0) return final;
  return `${final} (${daysText(counted)} counted ${assumedAs(f)})`;
}

/**
 * A past day's total in words: "1,100 kcal deficit", "500 kcal over", or "No deficit" once it
 * rounds to nothing. `warn` shows it in coral: a surplus on fat loss, else a day off its target.
 */
export function pastDayHeadline(result: DayResult, f: WeekForecast, unit: EnergyUnit): { text: string; warn: boolean } {
  if (hasBalance(f)) {
    const { headline, warn } = balancePastDay(result, f, unit);
    return { text: headline, warn };
  }
  const a = deficitAmount(result.deficit, unit);
  if (a.figure === '0') return { text: 'No deficit', warn: false };
  return { text: `${a.figure} ${unitNameOf(unit)} ${a.over ? 'over' : 'deficit'}`, warn: a.over };
}

/** The day's target beside what was eaten and burnt. Null for maintenance, whose target is the burn. */
export function pastDayTarget(f: WeekForecast): { label: string; kcal: number } | null {
  if (f.kind === 'maintenance') return null;
  return f.kind === 'muscle_gain'
    ? { label: 'Target surplus', kcal: -f.targetDeficit / 7 }
    : { label: 'Target deficit', kcal: f.targetDeficit / 7 };
}

/** What the ratings count as, under their buttons. */
export function ratingHelp(unit: EnergyUnit): string {
  const big = withUnit(OVER_BURN_KCAL.big, unit);
  const blowout = withUnit(OVER_BURN_KCAL.blowout, unit);
  return `Normal is about what you burnt. Big is ${big} over, Blowout ${blowout} over.`;
}

/**
 * The note under a past day on Today: why it counts at something other than its log, or that it
 * includes planned meals nobody confirmed. Null when there is nothing to say.
 */
export function pastDayNote(result: DayResult, f: WeekForecast, unit: EnergyUnit): string | null {
  const { committed, fullBurn, intake, rating, ratedByOwner } = result;
  // What was logged stays exact; every other figure rounds to 10.
  if (result.flags.includes('assumed')) {
    const logged = roundedEnergy(committed, unit) > 0 ? `Only ${formatEnergy(committed, unit)} logged` : 'No food logged';
    return `${logged}, so this day counts ${assumedAs(f)}.`;
  }
  if (ratedByOwner && rating === 'as_logged' && intake > committed) {
    const at = countsAtMinimum(f)
      ? `your minimum (${formatEnergyNumber(f.minimumKcal, unit, 10)})`
      : `your target (${formatEnergyNumber(f.goalIntake, unit, 10)})`;
    return `Only ${formatEnergy(committed, unit)} logged, so it counts at ${at}.`;
  }
  if (ratedByOwner && rating !== null && rating !== 'as_logged') {
    const rated = `You rated this day ${RATING_LABELS[rating]}`;
    const over = OVER_BURN_KCAL[rating];
    if (committed > fullBurn + over) return `${rated}, but more than that is logged, so the log counts.`;
    return over === 0
      ? `${rated}, so it counts ${assumedAs(f)}.`
      : `${rated}, so it counts as ${withUnit(over, unit)} over what you burnt.`;
  }
  if (result.flags.includes('unconfirmed')) return 'Includes planned meals you haven’t confirmed.';
  return null;
}

export type DayNote = { text: string; href: string | null };

/**
 * Notes about days that were counted on assumptions, for Today and Progress. Each links to the
 * first such day on Today, where food can be added or planned meals confirmed.
 */
export function dayFlagNotes(f: WeekForecast): DayNote[] {
  const missedDays = f.days.filter((d) => d.flags.includes('assumed'));
  const unconfirmedDays = f.days.filter((d) => d.flags.includes('unconfirmed'));
  const notes: DayNote[] = [];
  if (missedDays.length > 0) {
    const n = missedDays.length;
    notes.push({
      text:
        n === 1
          ? `1 day has less than your minimum logged and counts ${assumedAs(f)}.`
          : `${n} days have less than your minimum logged and count ${assumedAs(f)}.`,
      href: `/today?day=${missedDays[0].day}`,
    });
  }
  if (unconfirmedDays.length > 0) {
    notes.push({
      text:
        unconfirmedDays.length === 1
          ? "1 day has meals you haven't confirmed."
          : `${unconfirmedDays.length} days have meals you haven't confirmed.`,
      href: `/today?day=${unconfirmedDays[0].day}`,
    });
  }
  return notes;
}

/**
 * What the carry button would move into next week: the shortfall less anything already
 * carried in, up to the limit (the rest is dropped), matching `carryShortfall`. `label` is the figure
 * rounded to 10 in the owner's unit, or null when there is nothing worth carrying.
 */
export function carryOffer(
  f: WeekForecast,
  carryInKcal: number,
  limitKcal: number,
  unit: EnergyUnit,
): { label: string; carriedKcal: number } | null {
  if (f.shortfall <= 0) return null;
  const carriedKcal = Math.round(splitShortfall(f.shortfall, carryInKcal, limitKcal).carryable);
  const label = figure(carriedKcal, unit);
  return label === '0' ? null : { label, carriedKcal };
}

export type DayHeadline = {
  tone: 'ahead' | 'on' | 'short' | 'over';
  headline: string;
  detail: string;
  room: string;
  guard: string | null;
  /** Said once the goal is eaten up below the minimum: stopping here counts as a missed day. */
  light: string | null;
};

/**
 * The day in progress in words (spec 4.1): the projected deficit against the day's target,
 * the room left to eat, and, when the goal needs eating below the minimum, the gap a workout
 * would cover. Every comparison is made on the figures as shown: rounded to 10 in the owner's unit.
 */
export function dayHeadline(o: DayOutlook, unit: EnergyUnit): DayHeadline {
  if (o.kind !== 'fat_loss') return balanceDayHeadline(o, unit);
  const unitName = unitNameOf(unit);
  const deficit = roundedEnergy(o.deficit, unit, 10);
  const target = roundedEnergy(o.target, unit, 10);
  const diff = deficit - target;
  const targetText = grouped.format(target);
  const headline = deficit > 0 ? `${grouped.format(deficit)} ${unitName} deficit today` : 'No deficit today';

  let tone: DayHeadline['tone'];
  let detail: string;
  if (deficit < 0) {
    tone = 'over';
    detail = `${grouped.format(-deficit)} ${unitName} over your burn · target ${targetText}`;
  } else if (diff >= 10) {
    tone = 'ahead';
    detail = `Target ${targetText} · ${grouped.format(diff)} ahead`;
  } else if (diff > -10) {
    tone = 'on';
    detail = `Target ${targetText} · on target`;
  } else {
    // Includes a deficit that rounds to nothing: no deficit, and the whole target still short.
    tone = 'short';
    detail = `Target ${targetText} · ${grouped.format(-diff)} short`;
  }

  const roomLeft = roundedEnergy(o.room, unit, 10) > 0;
  const room = roomLeft
    ? `${withUnit(o.room, unit)} left to eat and stay on target`
    : 'Nothing left to eat without going short';

  return { tone, headline, detail, room, guard: guardLine(o, unit), light: roomLeft ? null : lightLine(o, unit) };
}

/**
 * Today says there is nothing left to eat once the goal intake is reached, which can be below the
 * minimum. A day that ends there counts as no deficit until the owner rates it As logged.
 */
function lightLine(o: DayOutlook, unit: EnergyUnit): string | null {
  if (o.guardGap === null) return null;
  const minimumKcal = o.goalIntake + o.guardGap;
  if (reachesMinimum(o.goalIntake - o.room, minimumKcal)) return null;
  return `That is under your minimum of ${withUnit(minimumKcal, unit)}. If it is all you eat today, rate the day ${RATING_LABELS.as_logged} tomorrow, or it counts as no deficit.`;
}

/**
 * "Your minimum is 1,860 kcal, 180 more than your goal allows. A workout burning 180 kcal covers it."
 * Every figure rounds to 10 in the owner's unit, as the week card's minimum does, and the line is
 * decided on the rounded figures: none when the gap rounds to nothing, and the workout covers it
 * once what is left of the gap rounds to nothing.
 */
function guardLine(o: DayOutlook, unit: EnergyUnit): string | null {
  if (o.guardGap === null) return null;
  const gap = roundedEnergy(o.guardGap, unit, 10);
  if (gap <= 0) return null;
  const left = roundedEnergy(o.guardGap - o.exercise, unit, 10);
  if (left <= 0) return 'Today’s workout covers the gap to your minimum.';
  const minimum = formatEnergy(o.goalIntake + o.guardGap, unit, 10);
  const workout = formatEnergy(o.guardGap - o.exercise, unit, 10);
  return `Your minimum is ${minimum}, ${grouped.format(gap)} more than your goal allows. A workout burning ${workout} covers it.`;
}

export type WeekStatus = { tone: 'ahead' | 'behind'; text: string; day: string };

/** The week in a few words for the status pill: how far off pace, and which day it is. */
export function weekStatus(f: WeekForecast, unit: EnergyUnit, todayIndex: number): WeekStatus {
  const isPast = isDone(f);
  const day = weekPosition(f, todayIndex);
  if (hasBalance(f)) return { ...balanceStatus(f, unit), day };
  // Where the week lands outranks pace: a week that can no longer reach the target is short.
  if (!isPast && f.shortfall > 0 && figure(f.shortfall, unit) !== '0') {
    return { tone: 'behind', text: `${figure(f.shortfall, unit)} short this week`, day };
  }
  const gap = gapText(f.gap, unit);
  if (gap.endsWith('behind')) return { tone: 'behind', text: `${gap} pace`, day };
  return { tone: 'ahead', text: gap.endsWith('ahead') ? `${gap} of pace` : gap, day };
}

export type DayCell = {
  day: string;
  name: string;
  status: 'past' | 'today' | 'future';
  value: string;
  /** What a screen reader hears for the value: "1,660 deficit", "200 over", "40 under your burn" or "today". */
  label: string;
  /** Shown in coral. */
  warn: boolean;
};

const shortDayName = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', timeZone: 'UTC' });

/**
 * One cell per day for the week strip: the deficit for days gone as a positive figure ("+200"
 * for a surplus), "Today", and blanks ahead. Maintenance and gain show signs both ways.
 */
export function weekDayCells(f: WeekForecast, unit: EnergyUnit): DayCell[] {
  return f.days.map((d) => ({
    day: d.day,
    name: shortDayName.format(new Date(`${d.day}T00:00:00Z`)).replace('.', ''),
    status: d.status,
    ...cellFigure(d, f, unit),
  }));
}

function cellFigure(d: DayResult, f: WeekForecast, unit: EnergyUnit): Pick<DayCell, 'value' | 'label' | 'warn'> {
  if (d.status === 'today') return { value: 'Today', label: 'today', warn: false };
  if (d.status === 'future') return { value: '', label: '', warn: false };
  if (hasBalance(f)) {
    const { value, label, warn } = balancePastDay(d, f, unit);
    return { value, label, warn };
  }
  const a = deficitAmount(d.deficit, unit);
  return a.over
    ? { value: `+${a.figure}`, label: `${a.figure} over`, warn: true }
    : { value: a.figure, label: `${a.figure} deficit`, warn: false };
}
