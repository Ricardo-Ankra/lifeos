import { describe, expect, it } from 'vitest';
import { matchPlanned, type PlannedKind } from './planned-workouts';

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
