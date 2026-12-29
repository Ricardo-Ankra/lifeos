import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { weekDays } from '@/domain/dates';
import type { DayRating } from '@/domain/day-rating';
import { computeWeekForecast, dayOutlook, type DayInput, type WeekForecast } from '@/domain/forecast';
import { ForecastStrip } from './forecast-strip';
import {
  carryOffer,
  dayFlagNotes,
  dayHeadline,
  forecastStripLines,
  pastDayHeadline,
  pastDayNote,
  pastDayTarget,
  pastWeekText,
  plannedDayText,
  plannedLine,
  projectedLine,
  weekDayCells,
  weekStatus,
} from './forecast-strip-lines';

type Kind = 'maintenance' | 'muscle_gain';
const WED_NOON = new Date('2026-12-16T10:00:00Z');
const NEXT_WEEK = new Date('2026-12-22T10:00:00Z');
const WEEK_BEFORE = new Date('2026-12-10T08:00:00Z');

/** A week from Monday 14 December with a burn of 3,050: maintenance, or a gain of 220 a day. `food` is Monday first. */
function balanceWeek(
  kind: Kind,
  food: (number | null)[] = [],
  o: {
    now?: Date;
    ratings?: (DayRating | null)[];
    floorKcal?: number;
    exercise?: Record<number, DayInput['exercise']>;
  } = {},
): WeekForecast {
  return computeWeekForecast({
    kind,
    weekStart: '2026-12-14',
    now: o.now ?? WED_NOON,
    baselineKcal: 3050,
    floorKcal: o.floorKcal ?? 1600,
    goalDeficitKcal: kind === 'maintenance' ? 0 : -1540,
    carryInKcal: 0,
    days: weekDays('2026-12-14').map((day, i) => ({
      day,
      food: typeof food[i] === 'number' ? [{ kcal: food[i] }] : [],
      planned: [],
      exercise: o.exercise?.[i] ?? [],
      rating: o.ratings?.[i] ?? null,
    })),
  });
}
const todayIndexOf = (f: WeekForecast) => f.days.findIndex((d) => d.status === 'today');
const texts = (f: WeekForecast, unit: 'kcal' | 'kj' = 'kcal') => forecastStripLines(f, unit, todayIndexOf(f));

describe('the week card', () => {
  it('gives the average a day against the burn, so far and projected', () => {
    const f = balanceWeek('maintenance', [3150, 3110]);
    expect(texts(f)).toEqual([
      { label: 'This week', text: 'Target: match your burn   Day 3 of 7' },
      { label: 'So far', text: '50 a day over your burn' },
    ]);
    expect(projectedLine(f, 'kcal')).toEqual({ label: 'Projected', text: '20 a day over your burn' });
  });

  it('says under your burn, and matching it', () => {
    expect(texts(balanceWeek('maintenance', [2750, 3050]))[1].text).toBe('100 a day under your burn');
    expect(texts(balanceWeek('maintenance', [3050, 3050]))[1].text).toBe('matching your burn');
  });

  it('heads a gain with its surplus', () => {
    expect(texts(balanceWeek('muscle_gain'))[0].text).toBe('Target surplus 1,540 kcal   Day 3 of 7');
    expect(texts(balanceWeek('muscle_gain'), 'kj')[0].text).toBe('Target surplus 6,440 kJ   Day 3 of 7');
    expect(texts(balanceWeek('muscle_gain', [3270, 3270]))[1].text).toBe('220 a day over your burn');
  });

  it('gives a finished week its result and nothing else', () => {
    const held = balanceWeek('maintenance', Array(7).fill(3110), { now: NEXT_WEEK });
    expect(texts(held).slice(1)).toEqual([{ label: 'Final', text: '60 a day over your burn' }]);
    expect(projectedLine(held, 'kcal')).toBeNull();
    const gained = balanceWeek('muscle_gain', [...Array(6).fill(3270), 3130], { now: NEXT_WEEK });
    expect(texts(gained).slice(1)).toEqual([{ label: 'Final', text: '1,400 of 1,540 surplus' }]);
  });

  it('has only a target and a projection before the week starts', () => {
    const f = balanceWeek('maintenance', [], { now: WEEK_BEFORE });
    expect(texts(f)).toEqual([{ label: 'This week', text: 'Target: match your burn   Week ahead' }]);
    expect(projectedLine(f, 'kcal')).toEqual({ label: 'Projected', text: 'matching your burn' });
  });

  it('draws those lines, and no To finish', () => {
    const f = balanceWeek('maintenance', [3150, 2950]);
    const html = renderToStaticMarkup(createElement(ForecastStrip, { forecast: f, unit: 'kcal', todayIndex: 2, showStatus: true }));
    expect(html).toContain('Target: match your burn');
    expect(html).toContain('So far');
    expect(html).toContain('Projected');
    expect(html).not.toContain('To finish');
    expect(html).toContain('aria-label="Monday 14 December, 100 over your burn"');
    expect(html).toContain('aria-label="Tuesday 15 December, 100 under your burn"');
    expect(html).toContain('aria-label="Wednesday 16 December, today"');
  });
});

describe('pastWeekText', () => {
  const past = (kind: Kind, food: (number | null)[]) => pastWeekText(balanceWeek(kind, food, { now: NEXT_WEEK }), 'kcal');

  it('gives the result', () => {
    expect(past('maintenance', Array(7).fill(3110))).toBe('Final 60 a day over your burn');
    expect(past('muscle_gain', [...Array(6).fill(3270), 3130])).toBe('Final 1,400 of 1,540 surplus');
    expect(past('muscle_gain', [2750, ...Array(6).fill(3050)])).toBe('Final 300 under your burn, against 1,540 surplus');
  });

  it('says how many days were counted at the burn', () => {
    expect(past('maintenance', [3110, 3110, 3110, 3110, 3110, null, null])).toBe(
      'Final 40 a day over your burn (2 days counted at your burn)',
    );
  });
});

describe('weekStatus', () => {
  const pill = (f: WeekForecast) => weekStatus(f, 'kcal', todayIndexOf(f));

  it('is on target within 100 a day', () => {
    expect(pill(balanceWeek('maintenance', [3150, 3110]))).toEqual({ tone: 'ahead', text: 'On target', day: 'Day 3 of 7' });
    expect(pill(balanceWeek('muscle_gain', [3270, null]))).toMatchObject({ tone: 'ahead', text: 'On target' });
    expect(pill(balanceWeek('maintenance', [], { now: WEEK_BEFORE }))).toEqual({ tone: 'ahead', text: 'On target', day: 'Week ahead' });
  });

  it('says how far off the week is in all', () => {
    expect(pill(balanceWeek('maintenance', [3770, 3770]))).toMatchObject({ tone: 'behind', text: '1,440 over this week' });
    expect(pill(balanceWeek('maintenance', [2330, 2330]))).toMatchObject({ tone: 'behind', text: '1,440 under this week' });
    expect(pill(balanceWeek('muscle_gain', [3770, 3770]))).toMatchObject({ tone: 'behind', text: '1,000 over target' });
    expect(pill(balanceWeek('muscle_gain', [1700, 3270], { ratings: ['as_logged'] }))).toMatchObject({ text: '1,570 under target' });
  });
});

describe('dayHeadline', () => {
  const today = (kind: Kind, eaten: number, unit: 'kcal' | 'kj' = 'kcal', floorKcal = 1600) =>
    dayHeadline(dayOutlook(balanceWeek(kind, [null, null, eaten], { floorKcal }), 2), unit);

  it('holds the burn', () => {
    expect(today('maintenance', 2650)).toEqual({
      tone: 'on',
      headline: 'At your burn today',
      detail: 'Target: match your burn · on target',
      room: '400 kcal left to reach your burn',
      guard: null,
      light: null,
    });
    expect(today('maintenance', 3090)).toMatchObject({
      tone: 'on', headline: '40 kcal over your burn today', detail: 'Target: match your burn · on target', room: 'You have reached your burn',
    });
    expect(today('maintenance', 3350)).toMatchObject({
      tone: 'over', headline: '300 kcal over your burn today', detail: 'Target: match your burn · 300 over',
    });
  });

  it('eats a surplus on a gain', () => {
    expect(today('muscle_gain', 2870)).toEqual({
      tone: 'on',
      headline: '220 kcal surplus today',
      detail: 'Target 220 · on target',
      room: '400 kcal left to reach your target',
      guard: null,
      light: null,
    });
    expect(today('muscle_gain', 3670)).toMatchObject({
      tone: 'over', headline: '620 kcal surplus today', detail: 'Target 220 · 400 over', room: 'You have reached your target',
    });
    expect(today('muscle_gain', 0, 'kj')).toMatchObject({ headline: '920 kJ surplus today', detail: 'Target 920 · on target' });
  });

  it('aims for the minimum when that is above the goal, and says so', () => {
    expect(today('maintenance', 3000, 'kcal', 3200)).toEqual({
      tone: 'on',
      headline: '150 kcal over your burn today',
      detail: 'Target: match your burn · on target',
      room: '200 kcal left to reach your minimum',
      guard: 'Your minimum of 3,200 kcal is above this goal, so today aims for your minimum.',
      light: null,
    });
  });
});

describe('a day gone by', () => {
  const headline = (kind: Kind, eaten: number, unit: 'kcal' | 'kj' = 'kcal') => {
    const f = balanceWeek(kind, [eaten]);
    return pastDayHeadline(f.days[0], f, unit);
  };

  it('is headed by its balance, in coral outside 100 of the target', () => {
    expect(headline('maintenance', 3010)).toEqual({ text: '40 kcal under your burn', warn: false });
    expect(headline('maintenance', 3170)).toEqual({ text: '120 kcal over your burn', warn: true });
    expect(headline('maintenance', 3050)).toEqual({ text: 'Matched your burn', warn: false });
    expect(headline('muscle_gain', 3270)).toEqual({ text: '220 kcal surplus', warn: false });
    expect(headline('muscle_gain', 3270, 'kj')).toEqual({ text: '920 kJ surplus', warn: false });
    expect(headline('muscle_gain', 3010)).toEqual({ text: '40 kcal under your burn', warn: true });
    expect(headline('muscle_gain', 3050)).toEqual({ text: 'No surplus', warn: true });
  });

  it('names the target only where the burn beside it is not the target', () => {
    expect(pastDayTarget(balanceWeek('maintenance'))).toBeNull();
    const gain = pastDayTarget(balanceWeek('muscle_gain'))!;
    expect(gain.label).toBe('Target surplus');
    expect(gain.kcal).toBeCloseTo(220, 6);
  });

  it('shows signs both ways in the strip', () => {
    const cells = weekDayCells(balanceWeek('maintenance', [3010, 3170]), 'kcal');
    expect(cells[0]).toMatchObject({ value: '-40', label: '40 under your burn', warn: false });
    expect(cells[1]).toMatchObject({ value: '+120', label: '120 over your burn', warn: true });
    expect(cells[2]).toMatchObject({ value: 'Today', label: 'today', warn: false });
    expect(weekDayCells(balanceWeek('maintenance', [3050]), 'kcal')[0]).toMatchObject({ value: '0', label: 'matched your burn' });
  });

  it('says a missed day counts at the burn', () => {
    const f = balanceWeek('muscle_gain', [null, 500]);
    expect(pastDayNote(f.days[0], f, 'kcal')).toBe('No food logged, so this day counts at your burn.');
    expect(pastDayNote(f.days[1], f, 'kcal')).toBe('Only 500 kcal logged, so this day counts at your burn.');
    expect(dayFlagNotes(f)[0].text).toBe('2 days have less than your minimum logged and count at your burn.');
    expect(dayFlagNotes(balanceWeek('maintenance', [3050]))[0].text).toBe(
      '1 day has less than your minimum logged and counts at your burn.',
    );
  });

  it('says what a rating counts at', () => {
    const f = balanceWeek('muscle_gain', [500, 500, null], { ratings: ['normal', 'as_logged'] });
    expect(pastDayNote(f.days[0], f, 'kcal')).toBe('You rated this day Normal, so it counts at your burn.');
    expect(pastDayNote(f.days[1], f, 'kcal')).toBe('Only 500 kcal logged, so it counts at your minimum (1,600).');
  });
});

it('never says deficit, short, pace or carry for these goals', () => {
  const said: (string | null)[] = [];
  for (const kind of ['maintenance', 'muscle_gain'] as const) {
    for (const food of [[], [3770, 3770, 4000], [1700, 2000, 500]]) {
      for (const now of [WED_NOON, NEXT_WEEK, WEEK_BEFORE]) {
        const f = balanceWeek(kind, food, { now, ratings: [null, 'normal'] });
        said.push(...texts(f).map((l) => l.text), projectedLine(f, 'kcal')?.text ?? null, pastWeekText(f, 'kcal'));
        said.push(weekStatus(f, 'kcal', todayIndexOf(f)).text, ...dayFlagNotes(f).map((n) => n.text));
        for (const d of f.days) said.push(pastDayHeadline(d, f, 'kcal').text, pastDayNote(d, f, 'kcal'));
        said.push(...weekDayCells(f, 'kcal').map((c) => c.label), ...Object.values(dayHeadline(dayOutlook(f, 2), 'kcal')));
        expect(carryOffer(f, 0, 1000, 'kcal')).toBeNull();
      }
    }
  }
  expect(said.filter((s) => s !== null && /deficit|short|pace|carr/i.test(s))).toEqual([]);
});

// 400 kcal in an hour is 273 after the baseline burn of 3,050 a day.
const hour = (kcal: number) => [{ kcal, hours: 1 }];

it.each(['maintenance', 'muscle_gain'] as const)('%s: a planned workout is more to eat', (kind) => {
  const f = balanceWeek(kind);
  const more = balanceWeek(kind, [], { exercise: { 4: hour(400), 5: hour(400) } });
  expect(plannedLine(f, more, 'kcal')).toEqual({ label: 'With your planned workouts', text: 'about 550 kcal more to eat this week' });
  expect(plannedLine(f, more, 'kj')?.text).toBe('about 2,280 kJ more to eat this week');
  expect(plannedLine(f, f, 'kcal')).toBeNull();
  expect(plannedDayText(f, more, 4, 1, 'kcal')).toBe('About 270 kcal more to eat once your workout is done');
  expect(plannedDayText(f, more, 5, 2, 'kcal')).toBe('About 270 kcal more to eat once your workouts are done');
  expect(plannedDayText(f, more, 3, 0, 'kcal')).toBeNull();
  // A burn no higher than the baseline adds nothing, so there is nothing to say.
  const slight = balanceWeek(kind, [], { exercise: { 4: hour(130) } });
  expect(plannedLine(f, slight, 'kcal')).toBeNull();
  expect(plannedDayText(f, slight, 4, 1, 'kcal')).toBeNull();
});
