import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { weekDays } from '@/domain/dates';
import { computeWeekForecast, type DayInput, type WeekForecast } from '@/domain/forecast';
import { ForecastStrip } from './forecast-strip';
import {
  carryOffer,
  dayFlagNotes,
  forecastStripLines,
  pastWeekText,
  projectedLine,
  signedDeficit,
  remainingParts,
  remainingText,
  weekDayCells,
  weekStatus,
} from './forecast-strip-lines';

// Same input as the "matches the spec example strip" test in domain/forecast.test.ts.
function specWeek(opts: {
  now: Date;
  floorKcal?: number;
  foodKcal?: number[];
  planned?: Record<number, DayInput['planned']>;
}): WeekForecast {
  const weekStart = '2026-12-14';
  const eaten = [2075, 2075, 2075, 2075, ...(opts.foodKcal ?? [])];
  const days: DayInput[] = weekDays(weekStart).map((day, i) => ({
    day,
    food: i < eaten.length ? [{ kcal: eaten[i] }] : [],
    planned: opts.planned?.[i] ?? [],
    exercise: [],
  }));
  return computeWeekForecast({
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
      { label: 'This week', text: 'target -7,700 kcal   Day 4 of 7' },
      { label: 'So far', text: '-3,900  (pace -4,400)   500 behind' },
      { label: 'To finish', text: '-1,270 a day for 3 days   (eat about 1,780 kcal a day)' },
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
    expect(lines[0].text).toBe('target -7,700 kcal   Day 7 of 7');
    expect(lines[2]).toEqual({ label: 'To finish', text: 'The week closes tonight.' });
  });

  it('shows the final figure for a past week', () => {
    const f = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
    const lines = forecastStripLines(f, 'kcal', -1);
    expect(lines[0].text).toBe('target -7,700 kcal   Week done');
    expect(lines[2]).toEqual({ label: 'Final', text: '-6,830 of -7,700' });
  });

  it('shows the same figures in kJ', () => {
    const lines = forecastStripLines(specWeek({ now: THURSDAY_END }), 'kj', 3);
    expect(lines[0].text).toBe('target -32,220 kJ   Day 4 of 7');
    expect(lines[1].text).toBe('-16,320  (pace -18,410)   2,090 behind');
    expect(lines[2].text).toBe('-5,300 a day for 3 days   (eat about 7,460 kJ a day)');
  });

  it('says ahead, with a plus sign for a surplus, and on pace', () => {
    const eatMore = specWeek({ now: THURSDAY_END });
    const ahead = { ...eatMore, soFar: 4900, gap: -500 };
    expect(forecastStripLines(ahead, 'kcal', 3)[1].text).toBe('-4,900  (pace -4,400)   500 ahead');
    const surplus = { ...eatMore, soFar: -200, gap: 4600 };
    expect(forecastStripLines(surplus, 'kcal', 3)[1].text).toContain('+200');
    const level = { ...eatMore, gap: 30 };
    expect(forecastStripLines(level, 'kcal', 3)[1].text).toMatch(/on pace$/);
    expect(forecastStripLines({ ...eatMore, gap: -45 }, 'kcal', 3)[1].text).toMatch(/on pace$/);
    expect(forecastStripLines({ ...eatMore, gap: -60 }, 'kcal', 3)[1].text).toMatch(/60 ahead$/);
  });

  it('never prints a negative zero', () => {
    const f = { ...specWeek({ now: THURSDAY_END }), soFar: 3, gap: 0 };
    expect(forecastStripLines(f, 'kcal', 3)[1].text).toBe('0  (pace -4,400)   on pace');
  });

  it('rounds the days left to half a day', () => {
    const f = { ...specWeek({ now: THURSDAY_END }), remainingDays: 2.4 };
    expect(forecastStripLines(f, 'kcal', 3)[2].text).toContain('for 2.5 days');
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
    expect(forecastStripLines(f, 'kcal', -1)[0].text).toBe('target -7,700 kcal   Week ahead');
  });
});

describe('projectedLine', () => {
  it('projects the week from what is planned while days are left', () => {
    const f = specWeek({ now: THURSDAY_END });
    // Four days at -975, and three days ahead counted at the daily target (-1,100 each).
    expect(f.projected).toBe(7200);
    expect(projectedLine(f, 'kcal')).toEqual({ label: 'Projected', text: '-7,200 of -7,700' });
    expect(projectedLine(f, 'kcal')?.text).toBe(`${signedDeficit(f.projected, 'kcal')} of -7,700`);
  });

  it('moves when a meal is planned on a day ahead', () => {
    const f = specWeek({ now: THURSDAY_END, planned: { 4: [{ kcal: 500, slot: 'dinner', skipped: false }] } });
    expect(f.projected).toBe(8650);
    expect(projectedLine(f, 'kcal')?.text).toBe('-8,650 of -7,700');
  });

  it('is in the owner\'s unit', () => {
    expect(projectedLine(specWeek({ now: THURSDAY_END }), 'kj')?.text).toBe('-30,120 of -32,220');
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

  it('shows the projected week while days are left', () => {
    const html = render({ forecast: specWeek({ now: THURSDAY_END }), unit: 'kcal', todayIndex: 3 });
    expect(html).toContain('<dt class="font-semibold text-muted">Projected</dt>');
    expect(html).toMatch(/<dd[^>]*>-7,200 of -7,700<\/dd>/);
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
  it('counts days with no food and days with unconfirmed meals', () => {
    const f = specWeek({ now: new Date('2026-12-17T10:00:00Z') });
    const flagged = {
      ...f,
      days: f.days.map((d, i) => ({
        ...d,
        flags: i === 0 ? (['neutral', 'unconfirmed'] as const).slice() : i === 1 ? (['neutral'] as const).slice() : [],
      })),
    };
    expect(dayFlagNotes(flagged)).toEqual([
      { text: '2 days have no food logged and are counted at your target.', href: null },
      { text: "1 day has meals you haven't confirmed.", href: `/week?start=${f.days[0].day}&day=${f.days[0].day}` },
    ]);
  });

  it('the unconfirmed note links to the first unconfirmed day', () => {
    const f = specWeek({ now: new Date('2026-12-17T10:00:00Z') });
    const flagged = {
      ...f,
      days: f.days.map((d, i) => ({ ...d, flags: i === 1 || i === 2 ? (['unconfirmed'] as const).slice() : [] })),
    };
    expect(dayFlagNotes(flagged)).toEqual([
      { text: "2 days have meals you haven't confirmed.", href: `/week?start=${f.days[0].day}&day=${f.days[1].day}` },
    ]);
  });

  it('says nothing when no day is flagged', () => {
    const f = specWeek({ now: THURSDAY_END });
    expect(dayFlagNotes({ ...f, days: f.days.map((d) => ({ ...d, flags: [] })) })).toEqual([]);
  });

  it('uses the singular for one day', () => {
    const f = specWeek({ now: THURSDAY_END });
    const one = { ...f, days: f.days.map((d, i) => ({ ...d, flags: i === 5 ? ['neutral' as const] : [] })) };
    expect(dayFlagNotes(one)).toEqual([
      { text: '1 day has no food logged and is counted at your target.', href: null },
    ]);
  });
});

describe('carryOffer', () => {
  const floored = () => specWeek({ now: THURSDAY_END, floorKcal: 1900 }); // shortfall 350

  it('offers the whole shortfall when nothing was carried in', () => {
    expect(carryOffer(floored(), 0, 'kcal')).toEqual({ label: '350', carriedKcal: 350 });
  });

  it('offers only what carryShortfall will carry when there is a carry-in', () => {
    expect(carryOffer(floored(), 200, 'kcal')).toEqual({ label: '150', carriedKcal: 150 });
  });

  it('offers nothing when the carry-in already covers the shortfall, or the floor does not bind', () => {
    expect(carryOffer(floored(), 350, 'kcal')).toBeNull();
    expect(carryOffer(specWeek({ now: THURSDAY_END }), 0, 'kcal')).toBeNull();
  });
});

describe('remainingText', () => {
  it('is an estimate rounded to 10', () => {
    expect(remainingText(1254, 'kcal')).toBe('about 1,250 kcal');
  });
  it('says over by only when the rounded figure is negative', () => {
    expect(remainingText(-120, 'kcal')).toBe('over by about 120 kcal');
    expect(remainingText(-3, 'kcal')).toBe('about 0 kcal');
    expect(remainingText(-1, 'kj')).toBe('about 0 kJ');
    expect(remainingText(-5, 'kj')).toBe('over by about 20 kJ');
  });
});

describe('pastWeekText', () => {
  const pastWeek = () => specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [2075, 2075, 2075] });
  const withNeutral = (f: WeekForecast, n: number): WeekForecast => ({
    ...f,
    days: f.days.map((d, i) => ({ ...d, flags: i < n ? ['neutral' as const] : [] })),
  });

  it('shows the final figure alone when every day had food', () => {
    expect(pastWeekText(withNeutral(pastWeek(), 0), 'kcal')).toBe('Final -6,830 of -7,700');
  });

  it('adds the number of days counted at target', () => {
    expect(pastWeekText(withNeutral(pastWeek(), 3), 'kcal')).toBe('Final -6,830 of -7,700 (3 days counted at target)');
  });

  it('uses the singular for one day', () => {
    expect(pastWeekText(withNeutral(pastWeek(), 1), 'kcal')).toBe('Final -6,830 of -7,700 (1 day counted at target)');
  });

  it('says no food was logged when all seven days were neutral', () => {
    const empty = specWeek({ now: new Date('2026-12-22T10:00:00Z'), foodKcal: [] });
    const allNeutral = {
      ...withNeutral(empty, 7),
      soFar: 7700,
    };
    expect(pastWeekText(allNeutral, 'kcal')).toBe('No food logged');
  });
});

describe('remainingParts', () => {
  it('splits the estimate into words, figure and unit', () => {
    expect(remainingParts(1254, 'kcal')).toEqual({ over: false, prefix: 'about', figure: '1,250', unitName: 'kcal' });
  });

  it('says over when the rounded figure is below zero', () => {
    expect(remainingParts(-120, 'kcal')).toEqual({ over: true, prefix: 'over by about', figure: '120', unitName: 'kcal' });
    expect(remainingParts(-3, 'kcal')).toEqual({ over: false, prefix: 'about', figure: '0', unitName: 'kcal' });
    expect(remainingParts(-5, 'kj')).toEqual({ over: true, prefix: 'over by about', figure: '20', unitName: 'kJ' });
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
    expect(cells[0]).toEqual({ day: '2026-12-14', name: 'Mon', status: 'past', value: '-980' });
    expect(cells[3].status).toBe('today');
    expect(cells[3].value).toBe('Today');
    expect(cells[4]).toEqual({ day: '2026-12-18', name: 'Fri', status: 'future', value: '' });
  });
});
