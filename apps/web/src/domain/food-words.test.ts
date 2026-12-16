import { describe, expect, it } from 'vitest';
import { foodWords, sameFood } from './food-words';

describe('food words', () => {
  it('lower-cases, drops short words and makes plurals singular', () => {
    expect([...foodWords('Chicken Breasts, 1 kg')]).toEqual(['chicken', 'breast']);
    expect([...foodWords('tomatoes cherries eggs pies')]).toEqual(['tomato', 'cherry', 'egg', 'pie']);
  });

  it('the same food is the same words, in any order or number', () => {
    expect(sameFood('Basmati rice', 'rice, basmati')).toBe(true);
    expect(sameFood('egg', 'Eggs')).toBe(true);
    expect(sameFood('tomato', 'Tomatoes')).toBe(true);
  });

  it('one more word makes it another food', () => {
    expect(sameFood('chicken breast', 'Chicken')).toBe(false);
    expect(sameFood('2% milk', 'milk')).toBe(false);
    expect(sameFood('', '')).toBe(false);
  });
});
