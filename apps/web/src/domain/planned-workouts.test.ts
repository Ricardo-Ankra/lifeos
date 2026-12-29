import { describe, expect, it } from 'vitest';
import { matchPlanned, workoutsToCome, type PlannedKind, type PlannedStatus } from './planned-workouts';

type Open = { kind: PlannedKind; name: string; activity: string | null };
const gym = (name: string): Open => ({ kind: 'gym', name, activity: 'weights' });
const act = (name: string, activity: string): Open => ({ kind: 'activity', name, activity });
const other = (name: string): Open => ({ kind: 'other', name, activity: null });

describe('matchPlanned', () => {
  it.each([
    [{ name: ' legs', activity: 'weights-hard' }, [act('Weights', 'weights'), gym('Legs')], 1], // the name wins over an earlier activity
    [{ name: 'Push', activity: 'weights-hard' }, [gym('Legs'), act('Weights', 'weights')], 1],
    [{ name: 'Push', activity: 'weights' }, [act('Heavy day', 'weights-hard')], 0], // the two weights count as one, both ways
    [{ name: 'Push', activity: 'weights' }, [gym('Legs')], undefined], // a planned session goes by its name only
    [{ name: 'Evening walk', activity: 'walk' }, [act('Walking', 'walk'), act('Walking', 'walk')], 0],
    [{ name: 'Evening walk', activity: 'walk' }, [act('Brisk walking', 'brisk-walk')], undefined],
    [{ name: 'Padel', activity: null }, [other('padel')], 0],
    [{ name: 'Tennis', activity: null }, [other('Padel')], undefined], // no activity on either side is not a match
    [{ name: 'Legs', activity: 'weights' }, [], undefined],
  ])('%o against %o', (workout, open, index) =>
    expect(matchPlanned(workout, open)).toBe(index === undefined ? undefined : open[index]),
  );
});

describe('workoutsToCome', () => {
  const plan = (day: string, status: PlannedStatus, minutes: number, kcal: number | null) => ({
    day,
    status,
    minutes,
    kcal,
  });

  it('keeps those still planned for today or later, with a burn known', () => {
    const days = [
      { planned: [plan('2026-12-15', 'planned', 30, 200)] }, // yesterday
      {
        planned: [
          plan('2026-12-16', 'planned', 40, 300),
          plan('2026-12-16', 'done', 45, 350),
          plan('2026-12-16', 'skipped', 50, 400),
          plan('2026-12-16', 'planned', 55, null),
        ],
      },
      { planned: [] },
      { planned: [{ ...plan('2026-12-18', 'planned', 60, 450), name: 'Legs' }] },
    ];
    expect(workoutsToCome(days, '2026-12-16')).toEqual([
      { day: '2026-12-16', minutes: 40, kcal: 300 },
      { day: '2026-12-18', minutes: 60, kcal: 450 },
    ]);
  });
});

describe('matchPlanned, running and jogging', () => {
  const plan = (activity: string) => ({ kind: 'activity' as const, name: activity, activity });
  it('takes the exact activity first, then the other one', () => {
    const open = [plan('run'), plan('jog')];
    expect(matchPlanned({ name: '5 km run', activity: 'jog' }, open)?.activity).toBe('jog');
    expect(matchPlanned({ name: '5 km run', activity: 'jog' }, [plan('run')])?.activity).toBe('run');
  });
});
