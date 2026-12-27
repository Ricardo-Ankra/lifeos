import { describe, expect, it } from 'vitest';
import { countPastDay } from './day-rating';

const base = { committed: 0, burn: 2100, floorKcal: 1750, goalIntake: 1000, rating: null };
const count = (o: Partial<Parameters<typeof countPastDay>[0]>) => countPastDay({ ...base, ...o });

describe('countPastDay', () => {
  it.each([
    // logged, rating, counts at, rating in force, chosen by the owner
    [1900, null, 1900, 'as_logged', false],
    [1750, null, 1750, 'as_logged', false],
    [1744, null, 2100, 'normal', false],
    [0, null, 2100, 'normal', false],
    [640, 'as_logged', 1750, 'as_logged', true],
    [1900, 'as_logged', 1900, 'as_logged', true],
    [640, 'normal', 2100, 'normal', true],
    [1900, 'normal', 2100, 'normal', true],
    [640, 'big', 2600, 'big', true],
    [640, 'blowout', 3100, 'blowout', true],
    [2900, 'big', 2900, 'big', true],
    [2900, 'normal', 2900, 'normal', true],
  ] as const)('%i logged, rated %s, counts at %i', (committed, rating, intake, inForce, byOwner) => {
    expect(count({ committed, rating })).toEqual({ intake, rating: inForce, byOwner });
  });

  it('counts a light day rated As logged at the goal intake when that is above the minimum', () => {
    expect(count({ committed: 640, goalIntake: 1850, rating: 'as_logged' }).intake).toBe(1850);
    // At or above the minimum it counts as logged, the same as with no rating.
    expect(count({ committed: 1800, goalIntake: 1850, rating: 'as_logged' }).intake).toBe(1800);
  });

  it('takes a log that reaches the minimum as shown, rounded to 10, for a full one', () => {
    // A minimum of 1,754 shows as 1,750 kcal, and 1,755 as 7,340 kJ (1,754.3 kcal).
    expect(count({ committed: 1750, floorKcal: 1754 })).toEqual({ intake: 1750, rating: 'as_logged', byOwner: false });
    expect(count({ committed: 7340 / 4.184, floorKcal: 1755 })).toMatchObject({ rating: 'as_logged', byOwner: false });
    expect(count({ committed: 1750, floorKcal: 1754, rating: 'as_logged' }).intake).toBe(1750);
  });

  it('never takes an empty day for a full log', () => {
    expect(count({ committed: 0, floorKcal: 3 }).rating).toBe('normal');
  });

  it('ignores As logged once nothing is logged', () => {
    expect(count({ committed: 0, rating: 'as_logged' })).toEqual({ intake: 2100, rating: 'normal', byOwner: false });
  });

  it('counts a surplus as logged when the minimum is set above the burn', () => {
    expect(count({ committed: 2300, floorKcal: 2500 })).toEqual({ intake: 2300, rating: 'as_logged', byOwner: false });
  });
});
