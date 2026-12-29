import { describe, expect, it } from 'vitest';
import { computeDayMacros, onTarget, weekMacroSummary, type MacroDayInput, type MacroPlanned } from './macros';

const NOW = new Date('2026-12-15T08:00:00Z'); // Tuesday 10:00 Johannesburg
const WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];

const planned = (slot: MacroPlanned['slot'], proteinG: number, skipped = false): MacroPlanned => ({
  slot,
  skipped,
  nutrition: { kcal: proteinG * 10, proteinG, carbsG: 20, fatG: 10, fibreG: 5, fibreUnknownKcal: 0 },
});

const week = (overrides: Record<string, Partial<MacroDayInput>> = {}): MacroDayInput[] =>
  WEEK.map((day) => ({ day, food: [], planned: [], ...overrides[day] }));

describe('computeDayMacros', () => {
  it('counts today’s planned meals only once their slot time has passed', () => {
    const days = computeDayMacros(
      week({
        '2026-12-15': {
          food: [{ kcal: 300, proteinG: 20, carbsG: 30, fatG: 10, fibreG: null, fibreUnknownKcal: 0 }],
          planned: [planned('breakfast', 30), planned('dinner', 40)],
        },
      }),
      NOW,
    );
    const tuesday = days[1];
    expect(tuesday.status).toBe('today');
    expect(tuesday.eaten.proteinG).toBe(50);
    expect(tuesday.committed.proteinG).toBe(90);
  });

  it('counts unconfirmed planned meals on past days and skips skipped ones', () => {
    const days = computeDayMacros(
      week({ '2026-12-14': { planned: [planned('lunch', 35), planned('dinner', 40, true)] } }),
      NOW,
    );
    expect(days[0].status).toBe('past');
    expect(days[0].eaten.proteinG).toBe(35);
    expect(days[0].committed.proteinG).toBe(35);
  });

  it('keeps entries without macros apart', () => {
    const days = computeDayMacros(
      week({
        '2026-12-15': {
          food: [
            { kcal: 320, proteinG: null, carbsG: null, fatG: null, fibreG: null, fibreUnknownKcal: 0 },
            { kcal: 100, proteinG: 5, carbsG: 10, fatG: null, fibreG: null, fibreUnknownKcal: 0 },
          ],
        },
      }),
      NOW,
    );
    expect(days[1].kcalWithoutMacros).toBe(420);
    expect(days[1].eaten.proteinG).toBe(0);
    expect(days[1].hasEntries).toBe(true);
  });

  it('counts every slot as passed between midnight and 04:00', () => {
    const late = new Date('2026-12-15T23:30:00Z'); // Wednesday 01:30, log day Tuesday
    const days = computeDayMacros(
      week({ '2026-12-15': { planned: [planned('dinner', 40), planned('snack', 10)] } }),
      late,
    );
    expect(days[1].status).toBe('today');
    expect(days[1].eaten.proteinG).toBe(50);
  });
});

describe('onTarget', () => {
  it('applies 90% for protein and 15% either side for fat and carbs', () => {
    expect(onTarget('proteinG', 158.4, 176)).toBe(true);
    expect(onTarget('proteinG', 158, 176)).toBe(false);
    expect(onTarget('proteinG', 300, 176)).toBe(true);
    expect(onTarget('fatG', 80.5, 70)).toBe(true);
    expect(onTarget('fatG', 81, 70)).toBe(false);
    expect(onTarget('carbsG', 161, 190)).toBe(false);
  });
});

describe('weekMacroSummary', () => {
  const target = { proteinG: 176, fatG: 70, carbsG: 190 };

  it('summarises the week so far over days with entries', () => {
    const days = computeDayMacros(
      week({
        '2026-12-14': { planned: [planned('lunch', 150)] },
        '2026-12-15': { food: [{ kcal: 500, proteinG: 170, carbsG: 50, fatG: 20, fibreG: null, fibreUnknownKcal: 0 }] },
        '2026-12-16': { planned: [planned('lunch', 100)] },
      }),
      NOW,
    );
    const summary = weekMacroSummary(days, days.map(() => target), 27);
    expect(summary.counted).toEqual(['2026-12-14', '2026-12-15']);
    const protein = summary.rows.find((r) => r.key === 'proteinG')!;
    expect(protein.average).toBe(160);
    expect(protein.target).toBe(176);
    expect(protein.onTargetDays).toBe(1);
  });

  it('lists past and today days with nothing logged as empty', () => {
    const days = computeDayMacros(
      week({ '2026-12-15': { food: [{ kcal: 500, proteinG: 170, carbsG: 50, fatG: 20, fibreG: null, fibreUnknownKcal: 0 }] } }),
      NOW,
    );
    expect(weekMacroSummary(days, days.map(() => target), 27).empty).toEqual(['2026-12-14']);
  });

  it('judges each day by its own target and shows the average target of the days counted', () => {
    const days = computeDayMacros(
      week({
        '2026-12-14': { food: [{ kcal: 500, proteinG: 0, carbsG: 200, fatG: 0, fibreG: null, fibreUnknownKcal: 0 }] },
        '2026-12-15': { food: [{ kcal: 500, proteinG: 0, carbsG: 300, fatG: 0, fibreG: null, fibreUnknownKcal: 0 }] },
      }),
      NOW,
    );
    const targets = days.map((_, i) => ({ ...target, carbsG: i === 1 ? 300 : 200 }));
    const carbs = weekMacroSummary(days, targets, 27).rows.find((r) => r.key === 'carbsG')!;
    expect(carbs).toMatchObject({ average: 250, target: 250, onTargetDays: 2 });
  });

  it('shows the plain target before anything is logged', () => {
    const days = computeDayMacros(week({}), NOW);
    expect(weekMacroSummary(days, days.map(() => target), 27).rows.map((r) => r.target)).toEqual([176, 70, 190]);
  });
});

const f = (kcal: number, fibreG: number | null, unknown = 0, macros = true) => ({
  kcal,
  proteinG: macros ? 10 : null,
  carbsG: macros ? 10 : null,
  fatG: macros ? 5 : null,
  fibreG,
  fibreUnknownKcal: unknown,
});

describe('the day’s fibre', () => {
  const fibreOn = (food: MacroDayInput['food'], plannedMeals: MacroPlanned[] = []) =>
    computeDayMacros(week({ '2026-12-15': { food, planned: plannedMeals } }), NOW)[1].fibre;

  it('adds up known grams and unknown calories, with planned meals whose time has passed', () => {
    const fibre = fibreOn([f(254, 14.8), f(420, null)], [planned('breakfast', 30), planned('dinner', 40)]);
    expect(fibre).toMatchObject({ kcal: 974, fibreUnknownKcal: 420, sameAsMacros: false });
    expect(fibre.fibreG).toBeCloseTo(19.8, 9);
  });

  it('ignores a black coffee', () => {
    expect(fibreOn([f(900, 12), f(5, null)]).fibreUnknownKcal).toBe(0);
  });

  it('knows when the food without macros is the food without fibre', () => {
    expect(fibreOn([f(500, 8), f(350, null, 0, false)])).toMatchObject({ fibreUnknownKcal: 350, sameAsMacros: true });
    expect(fibreOn([f(500, 8), f(350, null, 0, false), f(100, null)]).sameAsMacros).toBe(false);
    // Typed with fibre and no macros, beside as many calories with macros and no fibre.
    expect(fibreOn([f(350, 6, 0, false), f(350, null)]).sameAsMacros).toBe(false);
    expect(fibreOn([f(500, 8)]).sameAsMacros).toBe(false);
  });
});

describe('the week’s fibre', () => {
  const NOW_WED = new Date('2026-12-16T18:00:00Z');
  const summary = (...foods: MacroDayInput['food'][]) => {
    const days = computeDayMacros(week(Object.fromEntries(foods.map((food, i) => [WEEK[i], { food }]))), NOW_WED);
    return weekMacroSummary(days, days.map(() => ({ proteinG: 176, fatG: 70, carbsG: 190 })), 27);
  };

  it('counts days with at least half their calories known', () => {
    const s = summary([f(1000, 25)], [f(1000, 20), f(1000, null)], [f(900, 10), f(1000, null)]);
    expect(s.counted).toHaveLength(3);
    expect(s.fibre).toEqual({ counted: 2, average: 22.5, target: 27, onTargetDays: 1, atLeast: true });
  });

  it('is on target from 90%', () => {
    expect(summary([f(1000, 24.3)], [f(1000, 24.2)]).fibre).toMatchObject({ onTargetDays: 1, atLeast: false });
  });

  it('is null when no day has enough known, as in a week before the release', () => {
    expect(summary([f(1000, null)], [f(1000, null)]).fibre).toBeNull();
  });
});
