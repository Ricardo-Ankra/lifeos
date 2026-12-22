import { describe, expect, it } from 'vitest';
import { macroRow } from './macro-text';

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
