import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { weekDays } from '@/domain/dates';
import { computeWeekForecast, type DayInput, type DayOutlook, type DayResult, type WeekForecast } from '@/domain/forecast';
import { ForecastStrip } from './forecast-strip';
import {
  carryOffer,
  dayFlagNotes,
  dayHeadline,
  deficitAmount,
  forecastStripLines,
  pastDayHeadline,
  pastDayNote,
  pastWeekText,
  plannedDayText,
  plannedLine,
  projectedLine,
  ratingHelp,
  weekDayCells,
  weekStatus,
} from './forecast-strip-lines';

// Same input as the "matches the spec example strip" test in domain/forecast.test.ts.
function specWeek(opts: {
  now: Date;
  floorKcal?: number;
  foodKcal?: number[];
  planned?: Record<number, DayInput['planned']>;
  exercise?: Record<number, DayInput['exercise']>;
}): WeekForecast {
  const weekStart = '2026-12-14';
  const eaten = [2075, 2075, 2075, 2075, ...(opts.foodKcal ?? [])];
  const days: DayInput[] = weekDays(weekStart).map((day, i) => ({
    day,
    food: i < eaten.length ? [{ kcal: eaten[i] }] : [],
    planned: opts.planned?.[i] ?? [],
    exercise: opts.exercise?.[i] ?? [],
  }));
  return computeWeekForecast({
    kind: 'fat_loss',
    weekStart,
    now: opts.now,
    baselineKcal: 3050,
    floorKcal: opts.floorKcal ?? 1600,
    goalDeficitKcal: 7700,
    carryInKcal: 0,
    days,
  });
}

/** Where today sits in the week, read from the forecast itself. */
const todayIndexOf = (f: WeekForecast) => f.days.findIndex((d) => d.status === 'today');

const THURSDAY_END = new Date('2026-12-17T22:00:00Z'); // Fri 00:00 local: day 4 of 7 done

describe('forecastStripLines', () => {
  it('gives the three lines of the spec example', () => {
    const f = specWeek({ now: THURSDAY_END });
    expect(todayIndexOf(f)).toBe(3);
    const lines = forecastStripLines(f, 'kcal', todayIndexOf(f));
    expect(lines).toEqual([
      { label: 'This week', text: 'Target deficit 7,700 kcal   Day 4 of 7' },
      { label: 'So far', text: '3,900 deficit   (pace 4,400) · 500 behind' },
      { label: 'To finish', text: '1,270 deficit a day for 3 days   (eat about 1,780 kcal a day)' },
    ]);
  });

  it('states the minimum and the shortfall when the floor binds', () => {
    const lines = forecastStripLines(specWeek({ now: THURSDAY_END, floorKcal: 1900 }), 'kcal', 3);
    expect(lines[2]).toEqual({
      label: 'To finish',
      text: 'eat 1,900 kcal a day (your minimum). That leaves 350 kcal short this week.',
    });
  });

  it('says the week closes tonight on the last evening', () => {
    // Sun 20:00 local: 6.83 days elapsed, under half a day left
    const f = specWeek({ now: new Date('2026-12-20T18:00:00Z'), foodKcal: [2075, 2075] });
    const lines = forecastStripLines(f, 'kcal', 6);
    expect(lines[0].text).toBe('Target deficit 7,700 kcal   Day 7 of 7');
    // Six days at 975, and today at the 1,600 minimum: 7,300 of 7,700.
    expect(lines[2]).toEqual({ label: 'To finish', text: 'The week closes tonight, 400 kcal short.' });
  });

  it('shows the final figure for a past week', () => {
    const f = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    const lines = forecastStripLines(f, 'kcal', -1);
    expect(lines[0].text).toBe('Target deficit 7,700 kcal   Week done');
    expect(lines[2]).toEqual({ label: 'Final', text: '6,830 of 7,700 deficit' });
  });

  it('says a past week ended over rather than giving a negative figure', () => {
    const f = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    expect(forecastStripLines({ ...f, soFar: -200 }, 'kcal', -1)[2]).toEqual({
      label: 'Final',
      text: '200 over, against 7,700 deficit',
    });
  });

  it('shows the same figures in kJ', () => {
    const lines = forecastStripLines(specWeek({ now: THURSDAY_END }), 'kj', 3);
    expect(lines[0].text).toBe('Target deficit 32,220 kJ   Day 4 of 7');
    expect(lines[1].text).toBe('16,320 deficit   (pace 18,410) · 2,090 behind');
    expect(lines[2].text).toBe('5,300 deficit a day for 3 days   (eat about 7,460 kJ a day)');
  });

  it('says ahead, over for a surplus, and on pace', () => {
    const eatMore = specWeek({ now: THURSDAY_END });
    const ahead = { ...eatMore, soFar: 4900, gap: -500 };
    expect(forecastStripLines(ahead, 'kcal', 3)[1].text).toBe('4,900 deficit   (pace 4,400) · 500 ahead');
    const surplus = { ...eatMore, soFar: -200, gap: 4600 };
    expect(forecastStripLines(surplus, 'kcal', 3)[1].text).toBe('200 over   (pace 4,400) · 4,600 behind');
    const level = { ...eatMore, gap: 30 };
    expect(forecastStripLines(level, 'kcal', 3)[1].text).toMatch(/ · on pace$/);
    expect(forecastStripLines({ ...eatMore, gap: -45 }, 'kcal', 3)[1].text).toMatch(/ · on pace$/);
    expect(forecastStripLines({ ...eatMore, gap: -60 }, 'kcal', 3)[1].text).toMatch(/ · 60 ahead$/);
  });

  it('never prints a negative zero', () => {
    const f = { ...specWeek({ now: THURSDAY_END }), soFar: -3, gap: 0 };
    expect(forecastStripLines(f, 'kcal', 3)[1].text).toBe('0 deficit   (pace 4,400) · on pace');
  });

  // Mon to Wed at 2,075, and Thursday at 08:00 with `food` logged so far.
  const thursdayMorning = (food: number[], floorKcal = 1600) =>
    computeWeekForecast({
      kind: 'fat_loss',
      weekStart: '2026-12-14',
      now: new Date('2026-12-17T06:00:00Z'),
      baselineKcal: 3050,
      floorKcal,
      goalDeficitKcal: 7700,
      carryInKcal: 0,
      days: weekDays('2026-12-14').map((day, i) => ({
        day,
        food: (i < 3 ? [2075] : i === 3 ? food : []).map((kcal) => ({ kcal })),
        planned: [],
        exercise: [],
      })),
    });

  it('counts the days left in whole days, today included', () => {
    expect(forecastStripLines(thursdayMorning([269]), 'kcal', 3)[2].text).toBe(
      '1,190 deficit a day for 4 days   (eat about 1,860 kcal a day)',
    );
    const f = { ...specWeek({ now: THURSDAY_END }), daysToFinish: 1 };
    expect(forecastStripLines(f, 'kcal', 3)[2].text).toContain('a day for 1 day');
  });

  it('keeps the shortfall still when breakfast is logged', () => {
    const before = thursdayMorning([], 1900);
    const after = thursdayMorning([269], 1900);
    expect(weekStatus(before, 'kcal', 3).text).toBe('180 short this week');
    expect(weekStatus(after, 'kcal', 3).text).toBe('180 short this week');
    expect(forecastStripLines(after, 'kcal', 3)[2].text).toBe(
      'eat 1,900 kcal a day (your minimum). That leaves 180 kcal short this week.',
    );
  });

  it('says the week closes tonight, with what it is short of', () => {
    const lastAfternoon = computeWeekForecast({
      kind: 'fat_loss',
      weekStart: '2026-12-14',
      now: new Date('2026-12-20T13:00:00Z'), // Sun 15:00
      baselineKcal: 3050,
      floorKcal: 1900,
      goalDeficitKcal: 7700,
      carryInKcal: 0,
      days: weekDays('2026-12-14').map((day, i) => ({
        day,
        food: [{ kcal: i < 6 ? 2000 : 500 }],
        planned: [],
        exercise: [],
      })),
    });
    expect(forecastStripLines(lastAfternoon, 'kcal', 6)[2].text).toBe('The week closes tonight, 250 kcal short.');
    expect(weekStatus(lastAfternoon, 'kcal', 6).text).toBe('250 short this week');
    expect(carryOffer(lastAfternoon, 0, 10_000, 'kcal')).toEqual({ label: '250', carriedKcal: 250 });
    const onTarget = { ...lastAfternoon, shortfall: 0 };
    expect(forecastStripLines(onTarget, 'kcal', 6)[2].text).toBe('The week closes tonight.');
  });

  it('reassures when the owner is ahead and needs no more deficit', () => {
    const f = { ...specWeek({ now: THURSDAY_END }), soFar: 8000, gap: -3600, perDayNeeded: -100, recommendedIntake: 3150 };
    expect(forecastStripLines(f, 'kcal', 3)[2]).toEqual({
      label: 'To finish',
      text: "Eat about 3,150 kcal a day and you'll still hit the target.",
    });
  });

  it('labels a week that has not started', () => {
    const f = specWeek({ now: new Date('2026-12-10T10:00:00Z') });
    expect(forecastStripLines(f, 'kcal', -1)[0].text).toBe('Target deficit 7,700 kcal   Week ahead');
  });
});

describe('projectedLine', () => {
  it('projects the week from what is planned while days are left', () => {
    const f = specWeek({ now: THURSDAY_END });
    // Four days at -975, and three days ahead counted at the daily target (-1,100 each).
    expect(f.projected).toBe(7200);
    expect(projectedLine(f, 'kcal')).toEqual({ label: 'Projected', text: '7,200 of 7,700 deficit' });
  });

  it('moves when a meal over the daily target is planned on a day ahead', () => {
    // A day ahead counts at least the daily target, so only a plan over it moves the week.
    const f = specWeek({ now: THURSDAY_END, planned: { 4: [{ kcal: 2500, slot: 'dinner', skipped: false }] } });
    expect(f.projected).toBe(6650);
    expect(projectedLine(f, 'kcal')?.text).toBe('6,650 of 7,700 deficit');
  });

  it('says over, against the target, for a projected surplus', () => {
    const f = { ...specWeek({ now: THURSDAY_END }), projected: -200 };
    expect(projectedLine(f, 'kcal')?.text).toBe('200 over, against 7,700 deficit');
  });

  it('is in the owner\'s unit', () => {
    expect(projectedLine(specWeek({ now: THURSDAY_END }), 'kj')?.text).toBe('30,120 of 32,220 deficit');
  });

  it('is left out once the week is finished or closes tonight', () => {
    const past = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    expect(projectedLine(past, 'kcal')).toBeNull();
    const lastEvening = specWeek({ now: new Date('2026-12-20T18:00:00Z'), foodKcal: [2075, 2075] });
    expect(lastEvening.remainingDays).toBeLessThan(0.5);
    expect(projectedLine(lastEvening, 'kcal')).toBeNull();
  });
});

describe('ForecastStrip', () => {
  const render = (props: Parameters<typeof ForecastStrip>[0]) => renderToStaticMarkup(createElement(ForecastStrip, props));

  /** The text a reader sees or hears: the visible text and every aria-label, without markup. */
  const readable = (html: string) =>
    [html.replace(/<[^>]*>/g, ' '), ...[...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1])].join(' | ');

  it('shows the projected week while days are left', () => {
    const html = render({ forecast: specWeek({ now: THURSDAY_END }), unit: 'kcal', todayIndex: 3 });
    expect(html).toContain('<dt class="font-semibold text-muted">Projected</dt>');
    expect(html).toMatch(/<dd[^>]*>7,200 of 7,700 deficit<\/dd>/);
  });

  it('heads the card with the target deficit as a positive figure', () => {
    const html = render({ forecast: specWeek({ now: THURSDAY_END }), unit: 'kcal', todayIndex: 3 });
    expect(html).toMatch(/<p[^>]*>Target deficit 7,700 kcal<\/p>/);
  });

  it('shows so far as a deficit, with the pace and the gap muted', () => {
    const f = specWeek({ now: THURSDAY_END });
    const muted = (rest: string) => `<span class="font-semibold text-muted"> ${rest}</span>`;
    expect(render({ forecast: f, unit: 'kcal', todayIndex: 3 })).toContain(
      `<dd class="font-bold">3,900 deficit${muted('(pace 4,400) · 500 behind')}</dd>`,
    );
    expect(render({ forecast: { ...f, soFar: 4900, gap: -500 }, unit: 'kcal', todayIndex: 3 })).toContain(
      `<dd class="font-bold">4,900 deficit${muted('(pace 4,400) · 500 ahead')}</dd>`,
    );
    expect(render({ forecast: { ...f, soFar: 4400, gap: 0 }, unit: 'kcal', todayIndex: 3 })).toContain(
      `<dd class="font-bold">4,400 deficit${muted('(pace 4,400) · on pace')}</dd>`,
    );
    expect(render({ forecast: { ...f, soFar: -200, gap: 4600 }, unit: 'kcal', todayIndex: 3 })).toContain(
      `<dd class="font-bold">200 over${muted('(pace 4,400) · 4,600 behind')}</dd>`,
    );
  });

  it('shows what finishing takes as a deficit a day, with the intake beneath', () => {
    const html = render({ forecast: specWeek({ now: THURSDAY_END }), unit: 'kcal', todayIndex: 3 });
    expect(html).toContain(
      '<dd class="font-bold">1,270 deficit a day for 3 days<span class="block text-sm font-semibold text-muted">(eat about 1,780 kcal a day)</span></dd>',
    );
  });

  it('shows a surplus day as +200 in coral, read out as 200 over', () => {
    const f = specWeek({ now: THURSDAY_END });
    const forecast = { ...f, days: f.days.map((d, i) => (i === 1 ? { ...d, deficit: -200 } : d)) };
    const html = render({ forecast, unit: 'kcal', todayIndex: 3 });
    expect(html).toMatch(/aria-label="Tuesday 15 December, 200 over"/);
    expect(html).toMatch(/<span class="[^"]*text-coral-ink[^"]*">\+200<\/span>/);
    expect(html).toMatch(/aria-label="Monday 14 December, 980 deficit"/);
  });

  it('never shows a minus sign before a figure', () => {
    const f = specWeek({ now: THURSDAY_END });
    const past = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    const overDays = (w: WeekForecast) => ({ ...w, days: w.days.map((d, i) => (i < 2 ? { ...d, deficit: -200 } : d)) });
    const cases = [
      render({ forecast: f, unit: 'kcal', todayIndex: 3, showStatus: true }),
      render({ forecast: f, unit: 'kj', todayIndex: 3, showStatus: true }),
      render({ forecast: { ...overDays(f), soFar: -200, gap: 4600, projected: -300 }, unit: 'kcal', todayIndex: 3 }),
      render({ forecast: { ...overDays(f), soFar: -3, gap: 0, projected: -2 }, unit: 'kj', todayIndex: 3 }),
      render({ forecast: past, unit: 'kcal', todayIndex: -1 }),
      render({ forecast: { ...overDays(past), soFar: -500 }, unit: 'kcal', todayIndex: -1 }),
    ];
    for (const html of cases) expect(readable(html)).not.toMatch(/-\d/);
  });

  it('has no projected line for a finished week', () => {
    const past = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    expect(render({ forecast: past, unit: 'kcal', todayIndex: -1 })).not.toContain('Projected');
  });

  it('is headed "This week" unless given a title', () => {
    const forecast = specWeek({ now: THURSDAY_END });
    expect(render({ forecast, unit: 'kcal', todayIndex: 3 })).toMatch(/<h2[^>]*>This week<\/h2>/);
    const titled = render({ forecast, unit: 'kcal', todayIndex: -1, title: '21 to 27 Dec' });
    expect(titled).toMatch(/<h2[^>]*>21 to 27 Dec<\/h2>/);
    expect(titled).not.toContain('This week');
  });
});

describe('dayFlagNotes', () => {
  const noonThursday = new Date('2026-12-17T10:00:00Z');

  it('counts days under the minimum and days with unconfirmed meals, each linking to its first day', () => {
    const f = specWeek({ now: noonThursday, floorKcal: 2000 });
    const flagged = {
      ...f,
      days: f.days.map((d, i) => ({
        ...d,
        flags: i === 1 ? (['assumed', 'unconfirmed'] as const).slice() : i === 2 ? (['assumed'] as const).slice() : [],
      })),
    };
    expect(dayFlagNotes(flagged)).toEqual([
      { text: '2 days have less than your minimum logged and count as no deficit.', href: `/today?day=${f.days[1].day}` },
      { text: "1 day has meals you haven't confirmed.", href: `/today?day=${f.days[1].day}` },
    ]);
  });

  it('the unconfirmed note links to the first unconfirmed day on Today', () => {
    const f = specWeek({ now: noonThursday });
    const flagged = {
      ...f,
      days: f.days.map((d, i) => ({ ...d, flags: i === 1 || i === 2 ? (['unconfirmed'] as const).slice() : [] })),
    };
    expect(dayFlagNotes(flagged)).toEqual([
      { text: "2 days have meals you haven't confirmed.", href: `/today?day=${f.days[1].day}` },
    ]);
  });

  it('says nothing when no day is flagged', () => {
    const f = specWeek({ now: THURSDAY_END });
    expect(dayFlagNotes({ ...f, days: f.days.map((d) => ({ ...d, flags: [] })) })).toEqual([]);
  });

  it('uses the singular for one day', () => {
    const f = specWeek({ now: THURSDAY_END });
    const one = { ...f, days: f.days.map((d, i) => ({ ...d, flags: i === 2 ? ['assumed' as const] : [] })) };
    expect(dayFlagNotes(one)).toEqual([
      { text: '1 day has less than your minimum logged and counts as no deficit.', href: '/today?day=2026-12-16' },
    ]);
  });
});

describe('pastDayNote', () => {
  const week = (minimumKcal: number, goalIntake: number): WeekForecast => ({
    ...specWeek({ now: THURSDAY_END }),
    minimumKcal,
    goalIntake,
  });
  const f = week(1855, 1680); // burn 3,050
  const note = (d: Partial<DayResult>, unit: 'kcal' | 'kj' = 'kcal', w = f) => pastDayNote({ ...w.days[0], flags: [], ...d }, w, unit);
  const missed = (committed: number): Partial<DayResult> => ({
    committed,
    intake: 3050,
    rating: 'normal',
    ratedByOwner: false,
    flags: ['assumed'],
  });
  const rated = (rating: DayResult['rating'], committed: number, intake: number): Partial<DayResult> => ({
    committed,
    intake,
    rating,
    ratedByOwner: true,
  });

  it('says a missed day counts as no deficit, naming exactly what was logged', () => {
    expect(note(missed(640))).toBe('Only 640 kcal logged, so this day counts as no deficit.');
    expect(note(missed(640), 'kj')).toBe('Only 2,678 kJ logged, so this day counts as no deficit.');
    expect(note(missed(0))).toBe('No food logged, so this day counts as no deficit.');
    expect(note({ ...missed(640), flags: ['assumed', 'unconfirmed'] })).toBe(
      'Only 640 kcal logged, so this day counts as no deficit.',
    );
  });

  it('names the minimum, or the target when that is higher, for a light day rated As logged', () => {
    expect(note(rated('as_logged', 569, 1855))).toBe('Only 569 kcal logged, so it counts at your minimum (1,860).');
    expect(note(rated('as_logged', 569, 1855), 'kj')).toBe('Only 2,381 kJ logged, so it counts at your minimum (7,760).');
    expect(note(rated('as_logged', 569, 1950), 'kcal', week(1600, 1950))).toBe(
      'Only 569 kcal logged, so it counts at your target (1,950).',
    );
    expect(note(rated('as_logged', 2000, 2000))).toBeNull();
  });

  it('says when the owner’s rating decides the day, also once the log has been filled in', () => {
    expect(note(rated('normal', 2000, 3050))).toBe('You rated this day Normal, so it counts as no deficit.');
    expect(note(rated('big', 640, 3550))).toBe('You rated this day Big, so it counts as 500 kcal over what you burnt.');
    expect(note(rated('blowout', 640, 4050), 'kj')).toBe(
      'You rated this day Blowout, so it counts as 4,180 kJ over what you burnt.',
    );
  });

  it('says the log counts when it is over the rating', () => {
    expect(note(rated('big', 3600, 3600))).toBe('You rated this day Big, but more than that is logged, so the log counts.');
  });

  it('notes planned meals not yet confirmed, or nothing', () => {
    const logged: Partial<DayResult> = { committed: 2100, intake: 2100, rating: 'as_logged', ratedByOwner: false };
    expect(note({ ...logged, flags: ['unconfirmed'] })).toBe('Includes planned meals you haven’t confirmed.');
    expect(note(logged)).toBeNull();
  });
});

describe('pastDayHeadline', () => {
  const headline = (deficit: number, unit: 'kcal' | 'kj' = 'kcal') =>
    pastDayHeadline({ ...specWeek({ now: THURSDAY_END }).days[0], deficit }, specWeek({ now: THURSDAY_END }), unit);

  it('gives the deficit, what the day went over by, or neither', () => {
    expect(headline(1100)).toEqual({ text: '1,100 kcal deficit', warn: false });
    expect(headline(-500)).toEqual({ text: '500 kcal over', warn: true });
    expect(headline(-500, 'kj')).toEqual({ text: '2,090 kJ over', warn: true });
    expect(headline(0)).toEqual({ text: 'No deficit', warn: false });
    expect(headline(3)).toEqual({ text: 'No deficit', warn: false });
  });
});

describe('ratingHelp', () => {
  it('says what each rating counts as, in the owner’s unit', () => {
    expect(ratingHelp('kcal')).toBe('Normal is about what you burnt. Big is 500 kcal over, Blowout 1,000 kcal over.');
    expect(ratingHelp('kj')).toBe('Normal is about what you burnt. Big is 2,090 kJ over, Blowout 4,180 kJ over.');
  });
});

describe('carryOffer', () => {
  const floored = () => specWeek({ now: THURSDAY_END, floorKcal: 1900 }); // shortfall 350

  it('offers the whole shortfall when nothing was carried in', () => {
    expect(carryOffer(floored(), 0, 10_000, 'kcal')).toEqual({ label: '350', carriedKcal: 350 });
  });

  it('offers only what carryShortfall will carry when there is a carry-in', () => {
    expect(carryOffer(floored(), 200, 10_000, 'kcal')).toEqual({ label: '150', carriedKcal: 150 });
  });

  it('offers no more than the limit', () => {
    expect(carryOffer(floored(), 0, 100, 'kcal')).toEqual({ label: '100', carriedKcal: 100 });
    expect(carryOffer(floored(), 0, 0, 'kcal')).toBeNull();
  });

  it('offers nothing when the carry-in already covers the shortfall, or the floor does not bind', () => {
    expect(carryOffer(floored(), 350, 10_000, 'kcal')).toBeNull();
    expect(carryOffer(specWeek({ now: THURSDAY_END }), 0, 10_000, 'kcal')).toBeNull();
  });
});


describe('pastWeekText', () => {
  const pastWeek = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
  const withAssumed = (f: WeekForecast, n: number): WeekForecast => ({
    ...f,
    days: f.days.map((d, i) => ({ ...d, flags: i < n ? ['assumed' as const] : [] })),
  });

  it('shows the final figure alone when every day had food', () => {
    expect(pastWeekText(withAssumed(pastWeek, 0), 'kcal')).toBe('Final 6,830 of 7,700 deficit');
  });

  it('adds the number of days counted as no deficit', () => {
    expect(pastWeekText(withAssumed(pastWeek, 2), 'kcal')).toBe('Final 6,830 of 7,700 deficit (2 days counted as no deficit)');
    expect(pastWeekText(withAssumed(pastWeek, 1), 'kcal')).toBe('Final 6,830 of 7,700 deficit (1 day counted as no deficit)');
  });

  it('says over, against the target, for a week that ended in surplus', () => {
    expect(pastWeekText({ ...withAssumed(pastWeek, 0), soFar: -200 }, 'kcal')).toBe('Final 200 over, against 7,700 deficit');
  });

  it('says no food was logged only when nothing is logged and no day is rated', () => {
    const f = withAssumed(pastWeek, 7);
    const empty = { ...f, soFar: 0, days: f.days.map((d) => ({ ...d, committed: 0, ratedByOwner: false })) };
    expect(pastWeekText(empty, 'kcal')).toBe('No food logged');
    // One day with a little food, or one the owner rated, gives the week a final figure.
    const short = { ...empty, days: empty.days.map((d, i) => (i === 3 ? { ...d, committed: 569 } : d)) };
    expect(pastWeekText(short, 'kcal')).toBe('Final 0 of 7,700 deficit (7 days counted as no deficit)');
    const rated = {
      ...empty,
      soFar: -1000,
      days: empty.days.map((d, i) => (i === 3 ? { ...d, rating: 'blowout' as const, ratedByOwner: true, flags: [] } : d)),
    };
    expect(pastWeekText(rated, 'kcal')).toBe('Final 1,000 over, against 7,700 deficit (6 days counted as no deficit)');
  });
});

describe('deficitAmount', () => {
  it('gives the positive figure rounded to 10, without the unit', () => {
    expect(deficitAmount(1254, 'kcal')).toEqual({ figure: '1,250', over: false });
    expect(deficitAmount(1254, 'kj')).toEqual({ figure: '5,250', over: false });
  });

  it('is over only when the rounded figure is below zero', () => {
    expect(deficitAmount(-120, 'kcal')).toEqual({ figure: '120', over: true });
    expect(deficitAmount(-3, 'kcal')).toEqual({ figure: '0', over: false });
    expect(deficitAmount(-1, 'kj')).toEqual({ figure: '0', over: false });
    expect(deficitAmount(-5, 'kj')).toEqual({ figure: '20', over: true });
  });
});

describe('dayHeadline', () => {
  const o = (deficit: number, room = 1680, guardGap: number | null = null, exercise = 0): DayOutlook =>
    ({ kind: 'fat_loss', target: 550, deficit, room, goalIntake: 1680, guardGap, exercise });
  it('reads on target in the morning', () => {
    expect(dayHeadline(o(550), 'kcal')).toEqual({
      tone: 'on',
      headline: '550 kcal deficit today',
      detail: 'Target 550 · on target',
      room: '1,680 kcal left to eat and stay on target',
      guard: null,
      light: null,
    });
  });
  it('reads ahead, short and over', () => {
    expect(dayHeadline(o(1050), 'kcal')).toMatchObject({ tone: 'ahead', headline: '1,050 kcal deficit today', detail: 'Target 550 · 500 ahead' });
    expect(dayHeadline(o(350, 0), 'kcal')).toMatchObject({ tone: 'short', headline: '350 kcal deficit today', detail: 'Target 550 · 200 short', room: 'Nothing left to eat without going short' });
    expect(dayHeadline(o(-200, -750), 'kcal')).toMatchObject({ tone: 'over', headline: 'No deficit today', detail: '200 kcal over your burn · target 550' });
  });
  it('compares in the owner\'s unit after rounding', () => {
    // 554 kcal = 2,317.9 kJ (2,320) against 550 kcal = 2,301.2 kJ (2,300): the detail agrees with the figures shown.
    expect(dayHeadline(o(554), 'kj')).toMatchObject({
      tone: 'ahead',
      headline: '2,320 kJ deficit today',
      detail: 'Target 2,300 · 20 ahead',
      room: '7,030 kJ left to eat and stay on target',
    });
  });
  it('states the gap to the minimum, less any workout, or that the workout covers it, rounded to 10', () => {
    expect(dayHeadline(o(550, 1680, 175), 'kcal').guard).toBe('Your minimum is 1,860 kcal, 180 more than your goal allows. A workout burning 180 kcal covers it.');
    expect(dayHeadline(o(650, 1680, 175, 100), 'kcal').guard).toBe('Your minimum is 1,860 kcal, 180 more than your goal allows. A workout burning 80 kcal covers it.');
    expect(dayHeadline(o(750, 1680, 175, 200), 'kcal').guard).toBe('Today’s workout covers the gap to your minimum.');
  });

  it('counts within 10 as on target and a rounded zero as no deficit, never "0 over"', () => {
    expect(dayHeadline(o(546), 'kcal')).toMatchObject({ tone: 'on', headline: '550 kcal deficit today', detail: 'Target 550 · on target' });
    expect(dayHeadline(o(544), 'kcal')).toMatchObject({ tone: 'short', detail: 'Target 550 · 10 short' });
    expect(dayHeadline(o(-4, -754), 'kcal')).toEqual({
      tone: 'short',
      headline: 'No deficit today',
      detail: 'Target 550 · 550 short',
      room: 'Nothing left to eat without going short',
      guard: null,
      light: null,
    });
  });

  it('warns that stopping under the minimum counts as no deficit unless the day is rated', () => {
    // Goal intake 1,680, minimum 1,855.
    const light = (room: number, unit: 'kcal' | 'kj' = 'kcal') => dayHeadline(o(550, room, 175, 200), unit).light;
    expect(light(0)).toBe(
      'That is under your minimum of 1,860 kcal. If it is all you eat today, rate the day As logged tomorrow, or it counts as no deficit.',
    );
    expect(light(0, 'kj')).toMatch(/^That is under your minimum of 7,760 kJ\. /);
    expect(light(-100)).not.toBeNull();
    // Room left, or the minimum reached (as shown, rounded): nothing to warn about.
    expect(light(300)).toBeNull();
    expect(light(-170)).toBeNull();
    expect(light(-175)).toBeNull();
    expect(dayHeadline(o(550, 0), 'kcal').light).toBeNull();
  });

  it('treats a room that rounds to nothing as nothing left', () => {
    expect(dayHeadline(o(550, 4), 'kcal').room).toBe('Nothing left to eat without going short');
    expect(dayHeadline(o(550, 6), 'kcal').room).toBe('10 kcal left to eat and stay on target');
  });

  it('says the workout covers the gap once what is left of it rounds to nothing', () => {
    // A remainder of 3 rounds to 0, so the workout covers it; 7 rounds to 10.
    expect(dayHeadline(o(722, 1680, 175, 172), 'kcal').guard).toBe('Today’s workout covers the gap to your minimum.');
    expect(dayHeadline(o(718, 1680, 175, 168), 'kcal').guard).toBe(
      'Your minimum is 1,860 kcal, 180 more than your goal allows. A workout burning 10 kcal covers it.',
    );
    expect(dayHeadline(o(725, 1680, 175, 175), 'kcal').guard).toBe('Today’s workout covers the gap to your minimum.');
  });

  it('leaves out the guard line when the gap rounds to nothing', () => {
    expect(dayHeadline(o(550, 1680, 4), 'kcal').guard).toBeNull();
    expect(dayHeadline(o(550, 1680, 5), 'kcal').guard).toBe(
      'Your minimum is 1,690 kcal, 10 more than your goal allows. A workout burning 10 kcal covers it.',
    );
    // 1 kcal = 4.2 kJ, which rounds to nothing.
    expect(dayHeadline(o(550, 1680, 1), 'kj').guard).toBeNull();
  });

  it('gives the guard line in kJ, rounded to 10, for a kJ owner', () => {
    // 1,855 kcal = 7,761.3 kJ; 175 kcal = 732.2 kJ; 75 kcal = 313.8 kJ.
    expect(dayHeadline(o(650, 1680, 175, 100), 'kj').guard).toBe(
      'Your minimum is 7,760 kJ, 730 more than your goal allows. A workout burning 310 kJ covers it.',
    );
    expect(dayHeadline(o(550, 1680, 175), 'kj').guard).toBe(
      'Your minimum is 7,760 kJ, 730 more than your goal allows. A workout burning 730 kJ covers it.',
    );
    // What is left is decided in kJ: 1 kcal (4.2 kJ) rounds to nothing, 2 kcal (8.4 kJ) to 10.
    expect(dayHeadline(o(724, 1680, 175, 174), 'kj').guard).toBe('Today’s workout covers the gap to your minimum.');
    expect(dayHeadline(o(723, 1680, 175, 173), 'kj').guard).toBe(
      'Your minimum is 7,760 kJ, 730 more than your goal allows. A workout burning 10 kJ covers it.',
    );
  });
});

describe('weekStatus', () => {
  it('reads behind, with the day, in the spec example', () => {
    const f = specWeek({ now: THURSDAY_END });
    expect(weekStatus(f, 'kcal', todayIndexOf(f))).toEqual({ tone: 'behind', text: '500 behind pace', day: 'Day 4 of 7' });
  });

  it('reads ahead or on pace without the behind tone', () => {
    const f = specWeek({ now: THURSDAY_END });
    expect(weekStatus({ ...f, gap: -300 }, 'kcal', 3)).toEqual({ tone: 'ahead', text: '300 ahead of pace', day: 'Day 4 of 7' });
    expect(weekStatus({ ...f, gap: 20 }, 'kcal', 3)).toEqual({ tone: 'ahead', text: 'on pace', day: 'Day 4 of 7' });
  });

  it('says the week lands short when the minimum stops it reaching the target, whatever the pace', () => {
    const f = specWeek({ now: THURSDAY_END });
    const blocked = { ...f, gap: -700, floorBinds: true, shortfall: 374 };
    expect(weekStatus(blocked, 'kcal', 3)).toEqual({ tone: 'behind', text: '370 short this week', day: 'Day 4 of 7' });
  });

  it('names a finished week', () => {
    const f = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    expect(weekStatus(f, 'kcal', -1).day).toBe('Week done');
  });
});

describe('weekDayCells', () => {
  it('gives each day a short name, past deficits, today and blanks ahead', () => {
    const f = specWeek({ now: THURSDAY_END });
    const cells = weekDayCells(f, 'kcal');
    expect(cells.map((c) => c.name)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(cells[0]).toEqual({ day: '2026-12-14', name: 'Mon', status: 'past', value: '980', label: '980 deficit', warn: false });
    expect(cells[3]).toMatchObject({ status: 'today', value: 'Today', warn: false });
    expect(cells[4]).toEqual({ day: '2026-12-18', name: 'Fri', status: 'future', value: '', label: '', warn: false });
  });

  it('shows a past deficit as a positive figure and a surplus as +N, marked over', () => {
    const f = specWeek({ now: THURSDAY_END });
    const days = f.days.map((d, i) => (i === 0 ? { ...d, deficit: 1660 } : i === 1 ? { ...d, deficit: -200 } : i === 2 ? { ...d, deficit: -3 } : d));
    const cells = weekDayCells({ ...f, days }, 'kcal');
    expect(cells[0]).toMatchObject({ value: '1,660', warn: false });
    expect(cells[1]).toMatchObject({ value: '+200', warn: true });
    expect(cells[2]).toMatchObject({ value: '0', warn: false });
  });
});

// 400 kcal in an hour is 273 after the baseline burn of 3,050 a day.
const hour = (kcal: number) => [{ kcal, hours: 1 }];

describe('plannedLine', () => {
  const LABEL = 'With your planned workouts';
  const f = specWeek({ now: THURSDAY_END });
  const more = specWeek({ now: THURSDAY_END, exercise: { 4: hour(400) } });

  it('says where the week would land', () => {
    expect(plannedLine(f, more, 'kcal')).toEqual({ label: LABEL, text: '7,470 of 7,700 deficit' });
  });

  it('is left out when nothing is added, or too little to show', () => {
    expect(plannedLine(f, f, 'kcal')).toBeNull();
    expect(plannedLine(f, specWeek({ now: THURSDAY_END, exercise: { 4: hour(130) } }), 'kcal')).toBeNull();
  });

  it('is left out when Projected is', () => {
    const late = { now: new Date('2026-12-20T18:00:00Z'), foodKcal: [2075, 2075] };
    expect(plannedLine(specWeek(late), specWeek({ ...late, exercise: { 6: hour(400) } }), 'kcal')).toBeNull();
  });

  it('follows Projected in the strip', () => {
    const labels = (withPlanned?: WeekForecast | null) => {
      const html = renderToStaticMarkup(createElement(ForecastStrip, { forecast: f, unit: 'kcal', todayIndex: 3, withPlanned }));
      return [...html.matchAll(/<dt[^>]*>([^<]*)<\/dt>/g)].map((m) => m[1]);
    };
    expect(labels(more)).toEqual(['So far', 'To finish', 'Projected', LABEL]);
    expect(labels(null)).toEqual(['So far', 'To finish', 'Projected']);
    expect(labels()).toEqual(['So far', 'To finish', 'Projected']);
  });

  it('says nothing under a day on fat loss', () => {
    expect(plannedDayText(f, more, 4, 1, 'kcal')).toBeNull();
  });
});
