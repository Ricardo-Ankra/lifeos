import { describe, expect, it } from 'vitest';
import { weekDays, type Day } from './dates';
import type { DayRating } from './day-rating';
import { netExerciseKcal } from './energy';
import {
  computeWeekForecast,
  dayOutlook,
  onTargetBalance,
  splitShortfall,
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
  rating?: Record<Day, DayRating>;
};

function week(o: Overrides = {}): WeekInput {
  const weekStart = '2026-12-14';
  const days: DayInput[] = weekDays(weekStart).map((day) => ({
    day,
    food: (o.food?.[day] ?? []).map((kcal) => ({ kcal })),
    planned: (o.planned?.[day] ?? []).map(([slot, kcal, s]) => ({ kcal, slot, skipped: s === 'skipped' })),
    exercise: (o.exercise?.[day] ?? []).map(([kcal, hours]) => ({ kcal, hours })),
    rating: o.rating?.[day] ?? null,
  }));
  return {
    kind: 'fat_loss',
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
    expect(f.daysToFinish).toBe(3);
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
        // Over the minimum, so the day counts as logged (a past day under it counts as no deficit).
        planned: { '2026-12-14': [['lunch', 1700], ['dinner', 700, 'skipped']] },
      }),
    );
    expect(f.days[0].intake).toBe(1700);
    expect(f.days[0].flags).toEqual(['unconfirmed']);
  });

  it('treats an empty past day as no deficit and flags it', () => {
    const f = computeWeekForecast(week({ now: new Date('2026-12-16T13:00:00Z') }));
    expect(f.dailyTarget).toEqual({ intake: 1950, floorBinds: false });
    expect(f.days[0].intake).toBe(3050);
    expect(f.days[0].deficit).toBe(0);
    expect(f.days[0].flags).toEqual(['assumed']);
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
    expect(f.daysToFinish).toBe(7);
    expect(f.perDayNeeded).toBeCloseTo(1100, 6);
  });

  it('shows no per-day figure when the week is closing', () => {
    const food = Object.fromEntries(weekDays('2026-12-14').slice(0, 6).map((d) => [d, [1950]]));
    const f = computeWeekForecast(week({ now: new Date('2026-12-20T21:00:00Z'), food })); // Sun 23:00
    expect(f.remainingDays).toBeLessThan(0.5);
    expect(f.perDayNeeded).toBeNull();
    expect(f.intakeNeeded).toBeNull();
    expect(f.recommendedIntake).toBeNull();
    expect(f.floorBinds).toBe(false);
    expect(f.shortfall).toBe(0);
    expect(f.daysToFinish).toBe(0);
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

  it('treats a past day with only skipped planned meals as empty: no deficit, and flagged', () => {
    const f = computeWeekForecast(
      week({ now: WED_3PM, planned: { '2026-12-14': [['lunch', 600, 'skipped'], ['dinner', 700, 'skipped']] } }),
    );
    expect(f.days[0].intake).toBe(3050);
    expect(f.days[0].flags).toEqual(['assumed']);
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
        // Over the goal intake, so the day counts at its plan (a day ahead counts at least the target).
        food: { '2026-12-15': [1500] },
        planned: { '2026-12-15': [['dinner', 700], ['snack', 100, 'skipped']] },
        exercise: { '2026-12-15': [[600, 1]] },
      }),
    );
    const tue = f.days[1];
    expect(tue.status).toBe('future');
    expect(tue.intake).toBe(2200);
    expect(tue.committed).toBe(2200);
    expect(tue.burn).toBeCloseTo(3050 + netOneHourRun, 6);
    expect(f.projected).toBeCloseTo(6 * 1100 + (3050 + netOneHourRun - 2200), 4);
  });

  it("projects today's full day with every live planned meal, before and after slot time", () => {
    // Over the goal intake, so today counts at its plan (an unfinished day counts at least the target).
    const planned: Overrides['planned'] = {
      '2026-12-16': [['breakfast', 400], ['lunch', 600], ['dinner', 1000], ['snack', 50, 'skipped']],
    };
    // Monday and Tuesday have nothing logged, so they earn nothing.
    const wanted = 4 * 1100 + (3050 - 2000);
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
    // Monday and Tuesday have nothing logged, so they earn nothing.
    expect(f.projected).toBeCloseTo(5 * 1100, 4);
  });

  it('sums food and unconfirmed planned meals on a past day and flags it', () => {
    const f = computeWeekForecast(
      week({
        now: WED_3PM,
        // Over the minimum, so the day counts as logged (a past day under it counts as no deficit).
        food: { '2026-12-14': [900] },
        planned: { '2026-12-14': [['lunch', 800]] },
      }),
    );
    expect(f.days[0].intake).toBe(1700);
    expect(f.days[0].flags).toEqual(['unconfirmed']);
  });

  it('adds net exercise logged today to the burn so far', () => {
    const f = computeWeekForecast(week({ now: WED_3PM, exercise: { '2026-12-16': [[600, 1]] } }));
    expect(f.days[2].burn).toBeCloseTo((3050 * 15) / 24 + netOneHourRun, 6);
  });
});

describe('computeWeekForecast: one model of today', () => {
  it('never improves the projection when food is logged or planned today', () => {
    const now = new Date('2026-12-16T08:00:00Z'); // Wednesday, 10:00 local
    const before = computeWeekForecast(week({ now })).projected;
    const small = computeWeekForecast(week({ now, food: { '2026-12-16': [500] } })).projected;
    const big = computeWeekForecast(week({ now, food: { '2026-12-16': [2500] } })).projected;
    expect(small).toBeCloseTo(before, 6);
    expect(big).toBeLessThan(before);
  });
  it('projects a future day with a small plan at the target intake, not at the plan', () => {
    const f = computeWeekForecast(week({ planned: { '2026-12-18': [['dinner', 800]] } }));
    const empty = computeWeekForecast(week());
    expect(f.projected).toBeCloseTo(empty.projected, 6);
  });
  it('counts a past day under the minimum as no deficit and flags it', () => {
    const now = new Date('2026-12-16T08:00:00Z');
    const f = computeWeekForecast(week({ now, food: { '2026-12-14': [569] } }));
    expect(f.days[0].committed).toBe(569);
    expect(f.days[0].intake).toBe(3050);
    expect(f.days[0].flags).toContain('assumed');
    const g = computeWeekForecast(week({ now, floorKcal: 2200, food: { '2026-12-14': [569] } }));
    expect(g.days[0].intake).toBe(3050);
  });
  it('counts an empty past day the same way as a short one', () => {
    const now = new Date('2026-12-16T08:00:00Z');
    const f = computeWeekForecast(week({ now, floorKcal: 2200 }));
    expect(f.days[0].intake).toBe(3050);
    expect(f.days[0].committed).toBe(0);
    expect(f.days[0].flags).toEqual(['assumed']);
  });
  it('counts a past day at or above the minimum as logged, unflagged', () => {
    const now = new Date('2026-12-16T08:00:00Z');
    const f = computeWeekForecast(week({ now, food: { '2026-12-14': [1700] } }));
    expect(f.days[0].intake).toBe(1700);
    expect(f.days[0].flags).toEqual([]);
  });
  it('exposes the goal intake, uncapped, and moves it with a carry-in', () => {
    expect(computeWeekForecast(week({ floorKcal: 2200 })).goalIntake).toBeCloseTo(1950, 6);
    expect(computeWeekForecast(week({ carryInKcal: 700 })).goalIntake).toBeCloseTo(1850, 6);
  });
});

describe('computeWeekForecast: missed and rated days', () => {
  const now = new Date('2026-12-16T08:00:00Z'); // Wednesday
  const MON = '2026-12-14';

  it('a missed day earns no deficit, even with a workout', () => {
    const f = computeWeekForecast(week({ now, exercise: { [MON]: [[600, 1]] } }));
    expect(f.days[0].deficit).toBe(0);
    expect(f.days[0]).toMatchObject({ rating: 'normal', ratedByOwner: false, flags: ['assumed'] });
  });

  it('a rating moves the day, the week, To finish and the shortfall', () => {
    const food = { [MON]: [1950], '2026-12-15': [1950] };
    const plain = computeWeekForecast(week({ now, floorKcal: 1900, food }));
    const rated = computeWeekForecast(week({ now, floorKcal: 1900, food, rating: { [MON]: 'blowout' } }));
    expect(rated.days[0].deficit).toBe(-1000);
    expect(rated.days[0]).toMatchObject({ committed: 1950, rating: 'blowout', ratedByOwner: true, flags: [] });
    expect(plain.soFar - rated.soFar).toBeCloseTo(2100, 6);
    expect(plain.projected - rated.projected).toBeCloseTo(2100, 6);
    // Five days at the 1,900 minimum reach 5,750 at most. The week needs 7,700 + 1,000 - 1,100.
    expect(plain.shortfall).toBe(0);
    expect(rated.shortfall).toBeCloseTo(1850, 6);
    expect(rated.floorBinds).toBe(true);
  });

  it('ignores a rating on today and on days ahead', () => {
    const f = computeWeekForecast(week({ now, rating: { '2026-12-16': 'blowout', '2026-12-17': 'blowout' } }));
    expect(f).toEqual(computeWeekForecast(week({ now })));
    expect(f.days[2]).toMatchObject({ rating: null, ratedByOwner: false });
  });
});

describe('dayOutlook', () => {
  const now = new Date('2026-12-16T08:00:00Z'); // Wednesday is index 2
  it('is on target with room for the goal intake when nothing is eaten', () => {
    const o = dayOutlook(computeWeekForecast(week({ now })), 2);
    expect(o).toMatchObject({ target: 1100, deficit: 1100, room: 1950, goalIntake: 1950, guardGap: null, exercise: 0 });
  });
  it('lowers the room, not the deficit, until food passes the goal intake', () => {
    const o = dayOutlook(computeWeekForecast(week({ now, food: { '2026-12-16': [500] }, planned: { '2026-12-16': [['dinner', 700]] } })), 2);
    expect(o.room).toBe(750);
    expect(o.deficit).toBe(1100);
    const feast = dayOutlook(computeWeekForecast(week({ now, food: { '2026-12-16': [2450] } })), 2);
    expect(feast.room).toBe(-500);
    expect(feast.deficit).toBe(600);
  });
  it('banks a workout as extra deficit and leaves the room alone', () => {
    const f = computeWeekForecast(week({ now, exercise: { '2026-12-16': [[500, 1]] } }));
    const o = dayOutlook(f, 2);
    expect(o.exercise).toBeCloseTo(f.days[2].fullBurn - 3050, 6);
    expect(o.deficit).toBeCloseTo(1100 + o.exercise, 6);
    expect(o.room).toBe(1950);
  });
  it('gives the gap to the minimum only when the goal intake is below it, widened by a carry-in', () => {
    expect(dayOutlook(computeWeekForecast(week({ now, floorKcal: 2200 })), 2).guardGap).toBeCloseTo(250, 6);
    expect(dayOutlook(computeWeekForecast(week({ now, floorKcal: 2200, carryInKcal: 700 })), 2).guardGap).toBeCloseTo(350, 6);
  });
  it('counts every live planned meal, snacks included, in the 00:00 to 04:00 window', () => {
    const late = new Date('2026-12-16T23:30:00Z'); // Thursday 01:30 local, still Wednesday's log day
    const o = dayOutlook(computeWeekForecast(week({ now: late, planned: { '2026-12-16': [['snack', 300], ['dinner', 600, 'skipped']] } })), 2);
    expect(o.room).toBe(1650);
  });
  it('keeps the full target, spread with a carry-in and not held back by the minimum', () => {
    expect(dayOutlook(computeWeekForecast(week({ now, carryInKcal: 350 })), 2).target).toBeCloseTo(1150, 6);
    const floored = computeWeekForecast(week({ now, floorKcal: 2500 }));
    expect(floored.dailyTarget).toEqual({ intake: 2500, floorBinds: true });
    expect(dayOutlook(floored, 2)).toMatchObject({ target: 1100, deficit: 1100, room: 1950 });
  });
});

describe('splitShortfall', () => {
  it('drops the carried-in part first', () => {
    expect(splitShortfall(350, 200, 1000)).toEqual({ carryable: 150, dropped: 200 });
    expect(splitShortfall(100, 200, 1000)).toEqual({ carryable: 0, dropped: 100 });
    expect(splitShortfall(350, 0, 1000)).toEqual({ carryable: 350, dropped: 0 });
  });
  it('drops what is over the limit', () => {
    expect(splitShortfall(5845, 0, 1925)).toEqual({ carryable: 1925, dropped: 3920 });
    expect(splitShortfall(7345, 1500, 1925)).toEqual({ carryable: 1925, dropped: 5420 });
    expect(splitShortfall(350, 0, 0)).toEqual({ carryable: 0, dropped: 350 });
  });
});

describe('the shortfall and the To finish figures', () => {
  // Mon to Wed eaten at 2,075 (975 deficit each), so 4,775 of the 7,700 is left for Thu to Sun.
  // At a 1,900 minimum the four days can reach at most 4 x 1,150: 175 short.
  const THU_MORNING = new Date('2026-12-17T06:00:00Z'); // 08:00 local
  const THU_EVENING = new Date('2026-12-17T16:00:00Z'); // 18:00 local
  const pastFood = { '2026-12-14': [2075], '2026-12-15': [2075], '2026-12-16': [2075] };
  const thursday = (now: Date, food: number[], exercise: [number, number][] = []) =>
    computeWeekForecast(
      week({
        now,
        floorKcal: 1900,
        food: { ...pastFood, '2026-12-17': food },
        exercise: { '2026-12-17': exercise },
      }),
    );

  it('counts today as a whole day, so food logged under the minimum does not move it', () => {
    const before = thursday(THU_MORNING, []);
    expect(before.shortfall).toBeCloseTo(175, 6);
    expect(before.floorBinds).toBe(true);
    expect(before.recommendedIntake).toBe(1900);
    expect(before.daysToFinish).toBe(4);
    for (const food of [[269], [269, 600], [1900]]) {
      const after = thursday(THU_MORNING, food);
      expect(after.shortfall).toBeCloseTo(before.shortfall, 6);
      expect(after.perDayNeeded).toBeCloseTo(before.perDayNeeded!, 6);
      expect(after.recommendedIntake).toBe(before.recommendedIntake);
      expect(after.daysToFinish).toBe(4);
    }
  });

  it('does not drift as the hours pass', () => {
    const morning = thursday(THU_MORNING, [269]);
    const evening = thursday(THU_EVENING, [269]);
    expect(evening.shortfall).toBeCloseTo(morning.shortfall, 6);
    expect(evening.perDayNeeded).toBeCloseTo(morning.perDayNeeded!, 6);
    expect(evening.daysToFinish).toBe(morning.daysToFinish);
  });

  it('grows by what today goes over the minimum, and leaves today out of the days to finish', () => {
    const f = thursday(THU_MORNING, [2400]);
    // Today: 650 deficit. Fri to Sun at 1,900: 3 x 1,150. 2,925 + 650 + 3,450 = 7,025.
    expect(f.shortfall).toBeCloseTo(675, 6);
    expect(f.daysToFinish).toBe(3);
    expect(f.recommendedIntake).toBe(1900);
  });

  it('includes today while the minimum is more than what is eaten', () => {
    // 1,856 a day over four days would reach the target, but today has had 1,880 and the
    // minimum is 1,900, so today still counts at 1,900 and stays in the days to finish.
    const f = thursday(THU_MORNING, [1880]);
    expect(f.daysToFinish).toBe(4);
    expect(f.shortfall).toBeCloseTo(175, 6);
  });

  it('drops by the net burn of a workout logged today', () => {
    const net = netExerciseKcal({ kcal: 200, hours: 1 }, 3050);
    const f = thursday(THU_MORNING, [269], [[200, 1]]);
    expect(f.shortfall).toBeCloseTo(175 - net, 6);
  });

  it('counts a meal planned for later today, so the figure does not move when its time comes', () => {
    const planned = { '2026-12-17': [['lunch', 1500]] as [Slot, number][] };
    const at = (now: Date) =>
      computeWeekForecast(
        week({ now, floorKcal: 1900, food: { ...pastFood, '2026-12-17': [600] }, planned }),
      );
    // Today at 2,100: 950 deficit. Fri to Sun at 1,900. 2,925 + 950 + 3,450 = 7,325.
    expect(at(THU_MORNING).shortfall).toBeCloseTo(375, 6);
    expect(at(THU_EVENING).shortfall).toBeCloseTo(375, 6);
  });

  it('needs no minimum when the rest of the week can reach the target', () => {
    const f = computeWeekForecast(week({ now: THU_MORNING, food: { ...pastFood, '2026-12-17': [269] } }));
    // Floor 1,600: the four days need 4,775, about 1,194 a day, eating 1,856 a day.
    expect(f.floorBinds).toBe(false);
    expect(f.shortfall).toBe(0);
    expect(f.daysToFinish).toBe(4);
    expect(f.perDayNeeded).toBeCloseTo(1193.75, 6);
    expect(f.recommendedIntake).toBeCloseTo(1856.25, 6);
  });
});

describe('the last day of the week', () => {
  const SUN_MORNING = new Date('2026-12-20T06:00:00Z'); // 08:00 local
  const SUN_AFTERNOON = new Date('2026-12-20T13:00:00Z'); // 15:00 local, under half a day left
  const sunday = (now: Date, eachDay: number, today: number[], floorKcal: number) =>
    computeWeekForecast(
      week({
        now,
        floorKcal,
        food: Object.fromEntries(
          weekDays('2026-12-14').map((d, i) => [d, i < 6 ? [eachDay] : today]),
        ),
      }),
    );

  it('reports the shortfall once today has had more than the week allowed, and advises nothing', () => {
    // Mon to Sat: 6 x 1,100. Today 2,400: 650. 7,250 of 7,700.
    const f = sunday(SUN_MORNING, 1950, [2400], 1600);
    expect(f.shortfall).toBeCloseTo(450, 6);
    expect(f.daysToFinish).toBe(0);
    expect(f.perDayNeeded).toBeNull();
    expect(f.recommendedIntake).toBeNull();
  });

  it('does not ask for the minimum when today is already past it', () => {
    // Mon to Sat: 6 x 1,050. Today 2,400: 650. 6,950 of 7,700.
    const f = sunday(SUN_MORNING, 2000, [2400], 1900);
    expect(f.shortfall).toBeCloseTo(750, 6);
    expect(f.floorBinds).toBe(false);
    expect(f.recommendedIntake).toBeNull();
  });

  it('keeps the shortfall once under half a day is left', () => {
    // Mon to Sat: 6 x 1,050. Today counts at the 1,900 minimum: 1,150. 7,450 of 7,700.
    const f = sunday(SUN_AFTERNOON, 2000, [500], 1900);
    expect(f.remainingDays).toBeLessThan(0.5);
    expect(f.perDayNeeded).toBeNull();
    expect(f.shortfall).toBeCloseTo(250, 6);
  });
});

describe('maintenance and muscle gain', () => {
  const now = new Date('2026-12-16T10:00:00Z'); // Wed 12:00
  const [MON, TUE, WED] = ['2026-12-14', '2026-12-15', '2026-12-16'];
  const run = (kind: 'maintenance' | 'muscle_gain', o: Overrides = {}) =>
    computeWeekForecast({ ...week({ now, ...o }), kind, goalDeficitKcal: kind === 'maintenance' ? 0 : -1540 });

  it('averages days gone and today against the burn', () => {
    const { balance } = run('maintenance', { food: { [MON]: [3150], [TUE]: [3110] } });
    expect(balance).toMatchObject({ target: 0, days: 3 });
    expect(balance!.average).toBeCloseTo(160 / 3, 6);
    expect(balance!.projected).toBeCloseTo(160 / 7, 6);
  });

  it('counts a missed day at the burn, so a gain week loses that surplus', () => {
    const { balance } = run('muscle_gain', { food: { [MON]: [3270] } });
    expect(balance!.target).toBeCloseTo(220, 6);
    expect(balance!.average).toBeCloseTo(440 / 3, 6); // 220, 0, 220
    expect(balance!.projected).toBeCloseTo(1320 / 7, 6);
  });

  it('raises the day’s target by a workout’s net burn, that day only', () => {
    const f = run('maintenance', { exercise: { [WED]: [[600, 1]] }, food: { [WED]: [2650] } });
    const net = netExerciseKcal({ kcal: 600, hours: 1 }, 3050);
    expect(f.days[2].goalIntake).toBeCloseTo(3050 + net, 6);
    expect(f.days[3].goalIntake).toBeCloseTo(3050, 6);
    const o = dayOutlook(f, 2);
    expect(o).toMatchObject({ kind: 'maintenance', target: 0, guardGap: null });
    expect(o.room).toBeCloseTo(400 + net, 6);
    expect(o.deficit).toBeCloseTo(0, 6);
  });

  it('shows food past the day’s target as a surplus', () => {
    const o = dayOutlook(run('muscle_gain', { food: { [WED]: [3670] } }), 2);
    expect(o.target).toBeCloseTo(-220, 6);
    expect(o.deficit).toBeCloseTo(-620, 6);
    expect(o.room).toBeCloseTo(-400, 6);
  });

  it('has no carry, shortfall or To finish, whatever was eaten', () => {
    const f = run('maintenance', { food: { [MON]: [9000] }, carryInKcal: 500 });
    expect(f).toMatchObject({
      targetDeficit: 0, shortfall: 0, daysToFinish: 0, floorBinds: false,
      perDayNeeded: null, intakeNeeded: null, recommendedIntake: null,
    });
  });

  it('counts a light day rated As logged at the minimum', () => {
    const f = run('muscle_gain', { food: { [MON]: [1000] }, rating: { [MON]: 'as_logged' } });
    expect(f.days[0].intake).toBe(1600);
  });

  it('aims for the minimum when it is above the burn', () => {
    const f = run('maintenance', { floorKcal: 3200 });
    expect(dayOutlook(f, 2)).toMatchObject({ goalIntake: 3200, room: 3200, deficit: -150, guardGap: 150 });
    expect(f.balance!.projected).toBeCloseTo((150 * 5) / 7, 6); // two days gone at the burn, five at the minimum
  });

  it('has no average before the week starts, and all seven days once it is done', () => {
    expect(run('maintenance', { now: new Date('2026-12-10T08:00:00Z') }).balance).toMatchObject({ average: null, days: 0 });
    expect(run('maintenance', { now: new Date('2026-12-22T08:00:00Z') }).balance).toMatchObject({ average: 0, days: 7 });
  });

  it('is on target within 100 kcal as shown', () => {
    expect([104, -104, 105, -106].map(onTargetBalance)).toEqual([true, true, false, false]);
  });
});

it('gives a fat-loss week no balance, and each day the week’s goal intake', () => {
  const f = computeWeekForecast(week({ exercise: { '2026-12-14': [[600, 1]] } }));
  expect(f).toMatchObject({ kind: 'fat_loss', balance: null });
  expect(new Set(f.days.map((d) => d.goalIntake))).toEqual(new Set([f.goalIntake]));
});
