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
          food: [{ kcal: 300, proteinG: 20, carbsG: 30, fatG: 10 }],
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
            { kcal: 320, proteinG: null, carbsG: null, fatG: null },
            { kcal: 100, proteinG: 5, carbsG: 10, fatG: null },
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
        '2026-12-15': { food: [{ kcal: 500, proteinG: 170, carbsG: 50, fatG: 20 }] },
        '2026-12-16': { planned: [planned('lunch', 100)] },
      }),
      NOW,
    );
    const summary = weekMacroSummary(days, days.map(() => target));
    expect(summary.counted).toEqual(['2026-12-14', '2026-12-15']);
    const protein = summary.rows.find((r) => r.key === 'proteinG')!;
    expect(protein.average).toBe(160);
    expect(protein.target).toBe(176);
    expect(protein.onTargetDays).toBe(1);
  });

  it('lists past and today days with nothing logged as empty', () => {
    const days = computeDayMacros(
      week({ '2026-12-15': { food: [{ kcal: 500, proteinG: 170, carbsG: 50, fatG: 20 }] } }),
      NOW,
    );
    expect(weekMacroSummary(days, days.map(() => target)).empty).toEqual(['2026-12-14']);
  });

  it('judges each day by its own target and shows the average target of the days counted', () => {
    const days = computeDayMacros(
      week({
        '2026-12-14': { food: [{ kcal: 500, proteinG: 0, carbsG: 200, fatG: 0 }] },
        '2026-12-15': { food: [{ kcal: 500, proteinG: 0, carbsG: 300, fatG: 0 }] },
      }),
      NOW,
    );
    const targets = days.map((_, i) => ({ ...target, carbsG: i === 1 ? 300 : 200 }));
    const carbs = weekMacroSummary(days, targets).rows.find((r) => r.key === 'carbsG')!;
    expect(carbs).toMatchObject({ average: 250, target: 250, onTargetDays: 2 });
  });

  it('shows the plain target before anything is logged', () => {
    const days = computeDayMacros(week({}), NOW);
    expect(weekMacroSummary(days, days.map(() => target)).rows.map((r) => r.target)).toEqual([176, 70, 190]);
  });
});
