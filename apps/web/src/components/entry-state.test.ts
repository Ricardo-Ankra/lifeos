import { describe, expect, it } from 'vitest';
import { typedValue } from './entry-state';

describe('typedValue (edit form prefill)', () => {
  it('gives back exactly what a kJ owner typed', () => {
    // 1,250 kJ is 298.7 kcal; the prefill must be 1250, not a rounded conversion back.
    const entry = { kcal: 1250 / 4.184, enteredUnit: 'kj' as const, enteredValue: 1250 };
    expect(typedValue(entry, 'kj')).toBe('1250');
  });

  it('gives back what a kcal owner typed, decimals included', () => {
    expect(typedValue({ kcal: 312.5, enteredUnit: 'kcal', enteredValue: 312.5 }, 'kcal')).toBe('312.5');
  });

  it('converts only when the unit was changed since', () => {
    const kjEntry = { kcal: 1250 / 4.184, enteredUnit: 'kj' as const, enteredValue: 1250 };
    expect(typedValue(kjEntry, 'kcal')).toBe('299');
    expect(typedValue({ kcal: 300, enteredUnit: 'kcal', enteredValue: 300 }, 'kj')).toBe('1255');
  });
});
