import { expect, it } from 'vitest';
import { weighInText } from './weigh-in-text';

const w = { day: '2027-01-02', weightKg: 78.6 };

it('shows the weight and whichever readings were taken', () => {
  expect(weighInText({ ...w, bodyFatPct: 18.9, muscleKg: 35.6 })).toBe('78.6 kg, 18.9% fat, 35.6 kg muscle');
  expect(weighInText(w)).toBe('78.6 kg');
  expect(weighInText({ ...w, bodyFatPct: 18.9, muscleKg: null })).toBe('78.6 kg, 18.9% fat');
  expect(weighInText({ ...w, bodyFatPct: null, muscleKg: 35.6 })).toBe('78.6 kg, 35.6 kg muscle');
});
