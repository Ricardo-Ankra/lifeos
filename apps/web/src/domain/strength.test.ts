import { describe, expect, it } from 'vitest';
import { bestsOf, estimatedMax, mainBest, mergeBests, newBestMarks, type ExerciseKind, type SetFigures } from './strength';

const D = '2026-12-14';
const s = (weightKg: number | null, reps: number) => ({ weightKg, reps });
const of = (kind: ExerciseKind, ...sets: SetFigures[]) => bestsOf(kind, sets.map((set) => ({ set, day: D })));

it('estimates from 2 to 10 reps only', () => {
  expect(estimatedMax(s(80, 5))).toBeCloseTo(93.333, 3);
  expect(estimatedMax(s(60, 10))).toBeCloseTo(80, 6);
  expect(estimatedMax(s(60, 11))).toBeNull();
  expect(estimatedMax(s(100, 1))).toBeNull();
});

it('finds each best, and none at 0 kg', () => {
  const b = of('weighted', s(80, 5), s(85, 1), s(80, 8), s(50, 15));
  expect(b.tested?.value).toBe(85);
  expect(b.estimated?.set).toEqual(s(80, 8));
  expect(b.heaviest?.set).toEqual(s(85, 1));
  expect(of('weighted', s(0, 5))).toEqual({});
  expect(of('bodyweight', s(null, 12), s(10, 5))).toMatchObject({ reps: { value: 12 }, added: { value: 10, set: s(10, 5) } });
  expect(of('bodyweight', s(null, 12)).added).toBeUndefined();
});

it('keeps the earliest day of a tie, and the most reps at the heaviest weight', () => {
  const b = bestsOf('weighted', [{ set: s(80, 3), day: '2026-12-20' }, { set: s(80, 5), day: '2026-12-21' }, { set: s(80, 5), day: '2026-12-14' }]);
  expect(b.heaviest).toEqual({ value: 80, set: s(80, 5), day: '2026-12-14' });
});

it('counts more reps at the heaviest weight even on a later day', () => {
  const b = bestsOf('weighted', [{ set: s(80, 3), day: '2026-12-14' }, { set: s(80, 5), day: '2026-12-21' }]);
  expect(b.heaviest).toEqual({ value: 80, set: s(80, 5), day: '2026-12-21' });
});

describe('mergeBests', () => {
  it.each([
    ['weighted', s(60, 10), s(75, 2), 'estimated', s(60, 10)],
    ['bodyweight', s(5, 9), s(10, 9), 'reps', s(10, 9)],
    ['bodyweight', s(null, 9), s(0, 9), 'reps', s(0, 9)],
  ] as const)('breaks a tie the same way in either order: %s %o %o', (kind, x, y, best, winner) => {
    const a = of(kind, x);
    const b = of(kind, y);
    expect(mergeBests(a, b)).toEqual(mergeBests(b, a));
    expect(mergeBests(a, b)[best]?.set).toEqual(winner);
  });

  it('keeps the kinds only one side has', () =>
    expect(mergeBests(of('weighted', s(85, 1)), of('weighted', s(50, 15)))).toMatchObject({
      tested: { value: 85 },
      heaviest: { value: 85 },
    }));
});

it.each([
  [[s(80, 5), s(85, 1)], 'estimated'],
  [[s(80, 5), s(95, 1)], 'tested'],
  [[s(50, 15)], 'heaviest'],
] as const)('main figure', (sets, kind) => expect(mainBest('weighted', of('weighted', ...sets))?.kind).toBe(kind));

it('prefers the tested max when it equals the estimate', () =>
  expect(mainBest('weighted', of('weighted', s(60, 10), s(80, 1)))?.kind).toBe('tested'));

it('takes reps as the main bodyweight figure, and has none without sets', () => {
  expect(mainBest('bodyweight', of('bodyweight', s(10, 5)))?.kind).toBe('reps');
  expect(mainBest('weighted', {})).toBeNull();
});

describe('newBestMarks', () => {
  const before = of('weighted', s(80, 5)); // estimated 93.33, heaviest 80, no tested
  it.each([
    [s(80, 5), null], // a tie
    [s(82.5, 5), 'estimated'], // beats heaviest too; the estimate is named first
    [s(72, 9), null], // 93.6: under half a kilo more
    [s(90, 1), 'heaviest'], // no earlier single to beat
    [s(60, 1), null],
  ] as const)('%o', (set, mark) => expect(newBestMarks('weighted', before, [set])).toEqual([mark]));

  it.each([
    [s(75, 2), s(69, 5)],
    [s(26.5, 6), s(25.5, 8)], // 31.8 to 32.3, which floating point makes a hair under half a kilo
  ])('counts an estimate exactly half a kilo higher: %o, then %o', (earlier, set) =>
    expect(newBestMarks('weighted', of('weighted', earlier), [set])).toEqual(['estimated']));
  it('names a tested max once there is an earlier single', () =>
    expect(newBestMarks('weighted', of('weighted', s(85, 1)), [s(90, 1)])).toEqual(['tested']));
  it('compares with ticked sets above it in the same session', () =>
    expect(newBestMarks('weighted', before, [s(85, 5), null, s(82.5, 5), s(87.5, 5)])).toEqual(['estimated', null, null, 'estimated']));
  it('marks nothing when there was nothing before the session', () =>
    expect(newBestMarks('weighted', {}, [s(80, 5), s(90, 5)])).toEqual([null, null]));
  it('counts bodyweight reps first, then added weight', () => {
    const b = of('bodyweight', s(null, 9), s(5, 3));
    expect(newBestMarks('bodyweight', b, [s(10, 10), s(12.5, 2), s(null, 10)])).toEqual(['reps', 'added', null]);
  });
});
