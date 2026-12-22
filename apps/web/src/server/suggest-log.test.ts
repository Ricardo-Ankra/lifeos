import { describe, expect, it } from 'vitest';
import { mixName } from './suggest-log';

describe('mixName', () => {
  it('joins names the way a person would say them', () => {
    expect(mixName(['Chicken'])).toBe('Chicken');
    expect(mixName(['Chicken', 'Rice'])).toBe('Chicken and Rice');
    expect(mixName(['Chicken', 'Rice', 'Broccoli'])).toBe('Chicken, Rice and Broccoli');
  });
});
