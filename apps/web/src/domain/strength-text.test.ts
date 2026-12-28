import { expect, it } from 'vitest';
import type { BestKind, SetFigures } from './strength';
import { bestDayText, bestText, NEW_BEST_NAMES, setsText } from './strength-text';

const s = (weightKg: number | null, reps: number) => ({ weightKg, reps });
const best = (value: number, set: SetFigures) => ({ value, set, day: '2026-12-14' });

it.each([
  ['weighted', [s(80, 5), s(80, 5), s(80, 4)], '80 kg x 5, 5, 4'],
  ['weighted', [s(80, 5), s(82.5, 5), s(82.5, 4)], '80 kg x 5, 82.5 kg x 5, 4'],
  ['bodyweight', [s(null, 9), s(null, 8), s(null, 6)], '9, 8, 6'],
  ['bodyweight', [s(null, 9), s(10, 5), s(10, 4)], '9, +10 kg x 5, 4'],
  ['bodyweight', [s(10, 5), s(null, 9), s(0, 8)], '+10 kg x 5, bodyweight x 9, 8'],
] as const)('%s sets %o', (kind, sets, text) => expect(setsText(kind, [...sets])).toBe(text));

it.each<[BestKind, number, SetFigures, string, string]>([
  ['estimated', 93.33, s(80, 5), '93.5 kg', 'estimated 1 rep max'],
  ['tested', 95, s(95, 1), '95 kg', 'tested 1 rep max'],
  ['heaviest', 85, s(85, 3), '85 kg', 'heaviest set, 3 reps'],
  ['heaviest', 85, s(85, 1), '85 kg', 'heaviest set, 1 rep'],
  ['reps', 12, s(null, 12), '12 reps', 'in one set'],
  ['reps', 1, s(null, 1), '1 rep', 'in one set'],
  ['added', 10, s(10, 5), '+10 kg', 'heaviest added weight, 5 reps'],
])('%s best of %d', (kind, value, set, figure, label) =>
  expect(bestText(kind, best(value, set))).toEqual({ figure, label }));

it('names each kind of new best', () =>
  expect(NEW_BEST_NAMES).toEqual({
    tested: '1 rep max',
    estimated: 'estimated 1 rep max',
    heaviest: 'heaviest set',
    reps: 'most reps',
    added: 'heaviest added weight',
  }));

it('gives the year of a day only when it is not this one', () => {
  expect(bestDayText('2026-12-01', '2026-12-27')).toBe('1 Dec');
  expect(bestDayText('2024-03-09', '2026-12-27')).toBe('9 Mar 2024');
});
