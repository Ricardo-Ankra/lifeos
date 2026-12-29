import { describe, expect, it } from 'vitest';
import { alsoDoneText, burnText } from './planned-text';

describe('burnText', () => {
  it('says an estimate is about', () => {
    expect(burnText({ minutes: 60, kcal: 380, isEstimate: true }, 'kcal')).toBe('60 min · about 380 kcal');
  });

  it('gives a typed burn as it is', () => {
    expect(burnText({ minutes: 60, kcal: 512, isEstimate: false }, 'kcal')).toBe('60 min · 512 kcal');
  });

  it("follows the owner's unit", () => {
    expect(burnText({ minutes: 60, kcal: 380, isEstimate: true }, 'kj')).toBe('60 min · about 1,590 kJ');
  });

  it('gives only the minutes when no burn is known', () => {
    expect(burnText({ minutes: 60, kcal: null, isEstimate: true }, 'kcal')).toBe('60 min');
  });
});

describe('alsoDoneText', () => {
  it('lists the workouts that were done without a plan', () => {
    expect(
      alsoDoneText([
        { name: 'Walking', minutes: 40 },
        { name: 'Yoga', minutes: 30 },
      ]),
    ).toBe('Also done: Walking, 40 min; Yoga, 30 min');
  });

  it('says nothing when there are none', () => {
    expect(alsoDoneText([])).toBeNull();
  });
});
