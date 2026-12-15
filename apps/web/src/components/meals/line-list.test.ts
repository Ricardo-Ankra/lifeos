import { describe, expect, it } from 'vitest';
import { labelOf } from './line-list';

describe('labelOf', () => {
  it('uses the name, or the original text when the name is blank', () => {
    expect(labelOf({ name: 'basmati rice', text: '100 g basmati rice' })).toBe('basmati rice');
    expect(labelOf({ name: '', text: 'a pinch of ???' })).toBe('a pinch of ???');
    expect(labelOf({ name: ' ., ', text: 'a pinch of ???' })).toBe('a pinch of ???');
  });
});
