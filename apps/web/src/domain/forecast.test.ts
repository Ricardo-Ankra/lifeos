import { describe, expect, it } from 'vitest';
import { weekDays, type Day } from './dates';
import {
  computeWeekForecast,
  splitShortfall,
  todayDeficit,
  type DayInput,
  type Slot,
  type WeekInput,
} from './forecast';

type Overrides = {
  now?: Date;
  floorKcal?: number;
  carryInKcal?: number;
  food?: Record<Day, number[]>;
  planned?: Record<Day, ([Slot, number] | [Slot, number, 'skipped'])[]>;
  exercise?: Record<Day, [number, number][]>;
};

function week(o: Overrides = {}): WeekInput {
  const weekStart = '2026-12-14';
  const days: DayInput[] = weekDays(weekStart).map((day) => ({
    day,
    food: (o.food?.[day] ?? []).map((kcal) => ({ kcal })),
    planned: (o.planned?.[day] ?? []).map(([slot, kcal, s]) => ({ kcal, slot, skipped: s === 'skipped' })),
    exercise: (o.exercise?.[day] ?? []).map(([kcal, hours]) => ({ kcal, hours })),
  }));
  return {
    weekStart,
    now: o.now ?? new Date('2026-12-14T08:00:00Z'),
    baselineKcal: 3050,
    floorKcal: o.floorKcal ?? 1600,
    goalDeficitKcal: 7700,
    carryInKcal: o.carryInKcal ?? 0,
    days,
  };
}

const stripFood = {
  '2026-12-14': [2075],
  '2026-12-15': [2075],
  '2026-12-16': [2075],
  '2026-12-17': [2075],
};

describe('computeWeekForecast', () => {
  it('matches the spec example strip', () => {
    // Fri 00:00 local, so today is Thursday with fraction 1 and elapsedDays = 4
    const f = computeWeekForecast(week({ now: new Date('2026-12-17T22:00:00Z'), food: stripFood }));
    expect(f.soFar).toBeCloseTo(3900, 6);
    expect(f.pace).toBeCloseTo(4400, 6);
    expect(f.gap).toBeCloseTo(500, 6);
    expect(f.remainingDays).toBeCloseTo(3, 6);
    expect(f.perDayNeeded).toBeCloseTo(1266.667, 2);
    expect(f.intakeNeeded).toBeCloseTo(1783.333, 2);
    expect(f.recommendedIntake).toBeCloseTo(1783.333, 2);
    expect(f.floorBinds).toBe(false);
    expect(f.shortfall).toBe(0);
  });

  it('floor binds and states the shortfall', () => {
    const f = computeWeekForecast(
      week({ now: new Date('2026-12-17T22:00:00Z'), floorKcal: 1900, food: stripFood }),
    );
    expect(f.recommendedIntake).toBe(1900);
    expect(f.floorBinds).toBe(true);
    expect(f.shortfall).toBeCloseTo(350, 2);
  });

  it("counts today's planned meals only after their slot time", () => {
    // Wed 15:00 local
    const f = computeWeekForecast(
      week({
        now: new Date('2026-12-16T13:00:00Z'),
        planned: { '2026-12-16': [['breakfast', 400], ['lunch', 600], ['dinner', 700], ['snack', 200]] },
      }),
    );
    const wed = f.days[2];
    expect(wed.status).toBe('today');
    expect(wed.intake).toBe(1000);
    expect(wed.burn).toBeCloseTo(1906.25, 6);
  });

  it('counts every non-skipped planned meal, snacks included, in the 00:00 to 04:00 window', () => {
    // Thu 01:00 local, so today is still Wed
    const f = computeWeekForecast(
      week({
        now: new Date('2026-12-16T23:00:00Z'),
        planned: { '2026-12-16': [['breakfast', 400], ['dinner', 700], ['snack', 200, 'skipped'], ['snack', 100]] },
      }),
    );
    expect(f.days[2].status).toBe('today');
    expect(f.days[2].intake).toBe(1200);
  });

  it('counts unconfirmed past planned meals as eaten and flags the day; skipped meals do not count', () => {
    const f = computeWeekForecast(
      week({
        now: new Date('2026-12-16T13:00:00Z'),
        planned: { '2026-12-14': [['lunch', 600], ['dinner', 700, 'skipped']] },
      }),
    );
    expect(f.days[0].intake).toBe(600);
    expect(f.days[0].flags).toEqual(['unconfirmed']);
  });

  it('treats an empty past day as eating at the daily target and flags it neutral', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-16T13:00:00Z') }));
    expect(f.dailyTarget).toEqual({ intake: 1950, floorBinds: false });
    expect(f.days[0].intake).toBe(1950);
    expect(f.days[0].deficit).toBeCloseTo(1100, 6);
    expect(f.days[0].flags).toEqual(['neutral']);
  });

  it('adds net exercise to burn', () => {
    const f = computeWeekForecast(
      week({
        now: new Date('2026-12-16T13:00:00Z'),
        food: { '2026-12-14': [2000] },
        exercise: { '2026-12-14': [[600, 1]] },
      }),
    );
    expect(f.days[0].burn).toBeCloseTo(3050 + 600 - 3050 / 24, 6);
  });

  it('includes carry-in in the target', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-16T13:00:00Z'), carryInKcal: 350 }));
    expect(f.targetDeficit).toBe(8050);
  });

  it('projects empty future days at the daily target', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-14T08:00:00Z') })); // Mon 10:00
    // every day, today included, counts at the daily target: 7 x 1,100
    expect(f.projected).toBeCloseTo(7700, 4);
  });

  it('treats a week entirely in the future as all future with nothing elapsed', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-10T08:00:00Z') }));
    expect(f.days.every((d) => d.status === 'future')).toBe(true);
    expect(f.elapsedDays).toBe(0);
    expect(f.soFar).toBe(0);
  });

  it('shows no per-day figure when the week is closing', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-20T21:00:00Z') })); // Sun 23:00
    expect(f.remainingDays).toBeLessThan(0.5);
    expect(f.perDayNeeded).toBeNull();
    expect(f.intakeNeeded).toBeNull();
    expect(f.recommendedIntake).toBeNull();
    expect(f.floorBinds).toBe(false);
    expect(f.shortfall).toBe(0);
  });

  it('handles a week that is over', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-22T08:00:00Z') }));
    expect(f.days.every((d) => d.status === 'past')).toBe(true);
    expect(f.elapsedDays).toBe(7);
    expect(f.perDayNeeded).toBeNull();
  });

  it('rejects days that do not match the week', () => {
    const input = week();
    expect(() => computeWeekForecast({ ...input, days: input.days.slice(1) })).toThrow();
    expect(() => computeWeekForecast({ ...input, weekStart: '2026-12-21' })).toThrow();
  });
});

describe('computeWeekForecast: emptiness and exercise', () => {
  const WED_3PM = new Date('2026-12-16T13:00:00Z');
  const WED_930AM = new Date('2026-12-16T07:30:00Z');
  const MON_10AM = new Date('2026-12-14T08:00:00Z');
  const netOneHourRun = 600 - 3050 / 24;

  it('treats a past day with only skipped planned meals as empty: neutral and flagged', () => {
    const f = computeWeekForecast(
      week({ now: WED_3PM, planned: { '2026-12-14': [['lunch', 600, 'skipped'], ['dinner', 700, 'skipped']] } }),
    );
    expect(f.days[0].intake).toBe(1950);
    expect(f.days[0].flags).toEqual(['neutral']);
  });

  it('counts a future day with only skipped planned meals at the daily target', () => {
    const f = computeWeekForecast(
      week({ now: MON_10AM, planned: { '2026-12-15': [['lunch', 600, 'skipped']] } }),
    );
    expect(f.days[1].intake).toBe(1950);
    expect(f.projected).toBeCloseTo(7700, 4);
  });

  it('sums food, planned meals and exercise on a future day', () => {
    const f = computeWeekForecast(
      week({
        now: MON_10AM,
        food: { '2026-12-15': [500] },
        planned: { '2026-12-15': [['dinner', 700], ['snack', 100, 'skipped']] },
        exercise: { '2026-12-15': [[600, 1]] },
      }),
    );
    const tue = f.days[1];
    expect(tue.status).toBe('future');
    expect(tue.intake).toBe(1200);
    expect(tue.burn).toBeCloseTo(3050 + netOneHourRun, 6);
    expect(f.projected).toBeCloseTo(6 * 1100 + (3050 + netOneHourRun - 1200), 4);
  });

  it("projects today's full day with every live planned meal, before and after slot time", () => {
    const planned: Overrides['planned'] = {
      '2026-12-16': [['breakfast', 400], ['lunch', 600], ['dinner', 700], ['snack', 50, 'skipped']],
    };
    const wanted = 6 * 1100 + (3050 - 1700);
    const before = computeWeekForecast(week({ now: WED_930AM, planned }));
    const after = computeWeekForecast(week({ now: WED_3PM, planned }));
    expect(before.days[2].intake).toBe(400);
    expect(after.days[2].intake).toBe(1000);
    expect(before.projected).toBeCloseTo(wanted, 4);
    expect(after.projected).toBeCloseTo(wanted, 4);
  });

  it("projects today at the daily target when only skipped meals exist", () => {
    const f = computeWeekForecast(
      week({ now: WED_3PM, planned: { '2026-12-16': [['dinner', 700, 'skipped']] } }),
    );
    expect(f.projected).toBeCloseTo(7700, 4);
  });

  it('sums food and unconfirmed planned meals on a past day and flags it', () => {
    const f = computeWeekForecast(
      week({
        now: WED_3PM,
        food: { '2026-12-14': [500] },
        planned: { '2026-12-14': [['lunch', 600]] },
      }),
    );
    expect(f.days[0].intake).toBe(1100);
    expect(f.days[0].flags).toEqual(['unconfirmed']);
  });

  it('adds net exercise logged today to the burn so far', () => {
    const f = computeWeekForecast(week({ now: WED_3PM, exercise: { '2026-12-16': [[600, 1]] } }));
    expect(f.days[2].burn).toBeCloseTo((3050 * 15) / 24 + netOneHourRun, 6);
  });
});

describe('todayDeficit', () => {
  const WED_3PM = new Date('2026-12-16T13:00:00Z');
  const WED = 2;
  const net45MinGym = 400 - (3050 / 24) * 0.75;

  it('counts the whole day of baseline burn against the goal deficit, less what is eaten', () => {
    const f = computeWeekForecast(week({ now: WED_3PM, food: { '2026-12-16': [2500] } }));
    const d = todayDeficit(f, WED);
    expect(d.target).toBeCloseTo(1100, 6);
    expect(d.projected).toBeCloseTo(3050 - 2500, 6);
    expect(d.toGo).toBeCloseTo(1100 - 550, 6);
  });

  it('lets exercise close the gap', () => {
    const f = computeWeekForecast(
      week({ now: WED_3PM, food: { '2026-12-16': [2500] }, exercise: { '2026-12-16': [[400, 0.75]] } }),
    );
    const d = todayDeficit(f, WED);
    expect(d.projected).toBeCloseTo(3050 + net45MinGym - 2500, 6);
    expect(d.toGo).toBeCloseTo(550 - net45MinGym, 6);
  });

  it('goes negative once the day is past its target', () => {
    const f = computeWeekForecast(
      week({ now: WED_3PM, food: { '2026-12-16': [1500] }, exercise: { '2026-12-16': [[400, 0.75]] } }),
    );
    expect(todayDeficit(f, WED).toGo).toBeCloseTo(1100 - (1550 + net45MinGym), 6);
  });

  it('counts only planned meals whose slot time has passed, like Eaten', () => {
    const f = computeWeekForecast(
      week({ now: WED_3PM, planned: { '2026-12-16': [['lunch', 600], ['dinner', 700]] } }),
    );
    expect(todayDeficit(f, WED).projected).toBeCloseTo(3050 - 600, 6);
  });

  it('spreads a carried-in shortfall over the week', () => {
    const f = computeWeekForecast(week({ now: WED_3PM, carryInKcal: 350 }));
    expect(todayDeficit(f, WED).target).toBeCloseTo(1150, 6);
  });

  it('is not held back by the floor', () => {
    // The floor stops the intake target at 2,500, but the deficit target stays at 1,100.
    const f = computeWeekForecast(week({ now: WED_3PM, floorKcal: 2500, food: { '2026-12-16': [2500] } }));
    expect(f.dailyTarget).toEqual({ intake: 2500, floorBinds: true });
    expect(todayDeficit(f, WED).toGo).toBeCloseTo(550, 6);
  });
});

describe('splitShortfall', () => {
  it('drops the carried-in part first', () => {
    expect(splitShortfall(350, 200)).toEqual({ carryable: 150, dropped: 200 });
    expect(splitShortfall(100, 200)).toEqual({ carryable: 0, dropped: 100 });
    expect(splitShortfall(350, 0)).toEqual({ carryable: 350, dropped: 0 });
  });
});
