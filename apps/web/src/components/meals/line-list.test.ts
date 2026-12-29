import { describe, expect, it } from 'vitest';
import { labelOf, labelStart } from './line-list';

describe('labelOf', () => {
  it('uses the name, or the original text when the name is blank', () => {
    expect(labelOf({ name: 'basmati rice', text: '100 g basmati rice' })).toBe('basmati rice');
    expect(labelOf({ name: '', text: 'a pinch of ???' })).toBe('a pinch of ???');
    expect(labelOf({ name: ' ., ', text: 'a pinch of ???' })).toBe('a pinch of ???');
  });
});

describe('labelStart', () => {
  const chicken = { kcal: 120.4, proteinG: 22.53, carbsG: 0, fatG: 2.62, fibreG: null };

  it('fills the form from the food it has, rounded like a packet', () => {
    expect(labelStart(chicken, 'kcal')).toEqual({ value: '120', proteinG: '22.5', carbsG: '0', fatG: '2.6', fibreG: '' });
  });

  it('gives energy in kJ when that is the unit', () => {
    expect(labelStart(chicken, 'kj').value).toBe('504');
  });

  it('stays under the energy limit after rounding', () => {
    expect(labelStart({ kcal: 950, proteinG: 0, carbsG: 0, fatG: 100, fibreG: null }, 'kj').value).toBe('3974');
  });

  it('starts blank when there is no food yet', () => {
    expect(labelStart(null, 'kcal')).toEqual({ value: '', proteinG: '', carbsG: '', fatG: '', fibreG: '' });
  });

  it('starts the fibre box with one decimal, or empty when not known', () => {
    expect(labelStart({ ...chicken, fibreG: 10.74 }, 'kcal').fibreG).toBe('10.7');
    expect(labelStart({ ...chicken, fibreG: 0 }, 'kcal').fibreG).toBe('0');
    expect(labelStart({ ...chicken, fibreG: null }, 'kcal').fibreG).toBe('');
  });
});
