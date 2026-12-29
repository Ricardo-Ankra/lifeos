import { describe, expect, it } from 'vitest';
import {
  emptyDaysText,
  fibreRow,
  fibreText,
  gapLines,
  macroRow,
  soFarTitle,
  weekFibreLine,
  weekMacroLine,
} from './macro-text';

const day = (kcal: number, fibreG: number, fibreUnknownKcal = 0, sameAsMacros = false) => ({
  kcal,
  fibreG,
  fibreUnknownKcal,
  sameAsMacros,
});

describe('macroRow', () => {
  it('shows grams eaten against the target and what is left', () => {
    const r = macroRow('proteinG', 112.4, 176);
    expect(r.label).toBe('Protein');
    expect(r.figure).toBe('112 / 176 g');
    expect(r.end).toBe('64 g left');
    expect(r.over).toBe(false);
  });

  it('shows what a macro went over by, bad for fat and carbs', () => {
    const r = macroRow('fatG', 82, 70);
    expect(r.end).toBe('12 g over');
    expect(r.over).toBe(true);
    expect(r.overIsBad).toBe(true);
    expect(r.fill).toBe(1);
  });

  it('does not count going over on protein as bad', () => {
    expect(macroRow('proteinG', 190, 176).overIsBad).toBe(false);
  });

  it('fills nothing when the target is 0', () => {
    expect(macroRow('carbsG', 10, 0).fill).toBe(0);
  });
});

describe('soFarTitle', () => {
  it('names the first and last counted days', () => {
    expect(soFarTitle(['2026-12-14', '2026-12-17'])).toBe('Macros so far (Mon to Thu)');
  });

  it('names a single day alone', () => {
    expect(soFarTitle(['2026-12-14'])).toBe('Macros so far (Mon)');
  });
});

describe('emptyDaysText', () => {
  it('names one empty day', () => {
    expect(emptyDaysText(['2026-12-15'])).toBe('Tue has nothing logged.');
  });

  it('names two empty days', () => {
    expect(emptyDaysText(['2026-12-15', '2026-12-16'])).toBe('Tue and Wed have nothing logged.');
  });

  it('lists three or more with a final and', () => {
    expect(emptyDaysText(['2026-12-14', '2026-12-15', '2026-12-16'])).toBe('Mon, Tue and Wed have nothing logged.');
  });

  it('gives nothing when no day is empty', () => {
    expect(emptyDaysText([])).toBeNull();
  });
});

describe('weekMacroLine', () => {
  it('shows the daily average against the target and the days on target', () => {
    const l = weekMacroLine({ key: 'proteinG', average: 158.2, target: 176, onTargetDays: 2 }, 4);
    expect(l.label).toBe('Protein');
    expect(l.average).toBe('avg 158 g a day of 176 g');
    expect(l.onTarget).toBe('on target 2 of 4 days');
  });
});

describe('fibreRow', () => {
  it.each([
    ['nothing logged', day(0, 0), '0 / 27 g', '27 g left', 'Fibre 0 of 27 g'],
    ['complete', day(900, 18.2), '18 / 27 g', '9 g left', 'Fibre 18 of 27 g'],
    ['partly known', day(900, 18.2, 420), 'at least 18 / 27 g', '9 g left', 'Fibre at least 18 of 27 g'],
    ['reached', day(900, 33), '33 / 27 g', '6 g over', 'Fibre 33 of 27 g'],
    ['reached, partly known', day(900, 33, 420), 'at least 33 / 27 g', '6 g over', 'Fibre at least 33 of 27 g'],
    ['not known', day(420, 0, 420), 'not known / 27 g', null, 'Fibre not known, target 27 g'],
  ])('%s', (_name, d, figure, end, meter) => {
    expect(fibreRow(d, 27)).toMatchObject({ label: 'Fibre', figure, end, meter });
  });

  it('has an empty bar when not known and a full one when reached', () => {
    expect(fibreRow(day(420, 0, 420), 27).fill).toBe(0);
    expect(fibreRow(day(900, 33), 27).fill).toBe(1);
    expect(fibreRow(day(900, 13.5), 27).fill).toBe(0.5);
  });
});

describe('gapLines', () => {
  it('says once what is missing when it is the same food', () => {
    expect(gapLines(350, day(850, 8, 350, true))).toEqual([{ kcal: 350, text: 'logged without macros or fibre' }]);
  });

  it('says each when the food differs, and nothing when nothing is missing', () => {
    expect(gapLines(350, day(850, 8, 450))).toEqual([
      { kcal: 350, text: 'logged without macros' },
      { kcal: 450, text: 'logged without fibre' },
    ]);
    expect(gapLines(0, day(850, 8, 420))).toEqual([{ kcal: 420, text: 'logged without fibre' }]);
    expect(gapLines(350, day(850, 8))).toEqual([{ kcal: 350, text: 'logged without macros' }]);
    expect(gapLines(0, day(850, 8))).toEqual([]);
  });
});

describe('weekFibreLine', () => {
  const w = { counted: 4, average: 22.4, target: 27, onTargetDays: 3, atLeast: true };

  it('says at least, and how many days had enough known', () => {
    expect(weekFibreLine(w, 6)).toEqual({
      label: 'Fibre',
      average: 'avg at least 22 g a day of 27 g',
      onTarget: 'on target 3 of 4 days with enough known',
    });
    expect(weekFibreLine({ ...w, counted: 1, onTargetDays: 1, atLeast: false }, 1)).toEqual({
      label: 'Fibre',
      average: 'avg 22 g a day of 27 g',
      onTarget: 'on target 1 of 1 day',
    });
  });

  it('says so when no day has enough', () => {
    expect(weekFibreLine(null, 5)).toEqual({
      label: 'Fibre',
      average: 'Not enough of your food has a fibre figure yet.',
      onTarget: null,
    });
  });
});

describe('fibreText', () => {
  it('writes a total on one line', () => {
    expect([day(300, 8.3), day(300, 8.3, 110), day(300, 0, 300)].map(fibreText)).toEqual([
      'Fibre 8 g',
      'Fibre at least 8 g',
      'Fibre not known',
    ]);
  });
});
