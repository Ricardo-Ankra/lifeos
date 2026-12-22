import { describe, expect, it } from 'vitest';
import { emptyDaysText, macroRow, soFarTitle, weekMacroLine } from './macro-text';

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
