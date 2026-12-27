import { describe, expect, it } from 'vitest';
import { formAlert, typedValue, workoutTime } from './entry-state';

describe('typedValue (edit form prefill)', () => {
  it('gives back exactly what a kJ owner typed', () => {
    // 1,250 kJ is 298.7 kcal; the prefill must be 1250, not a rounded conversion back.
    const entry = { kcal: 1250 / 4.184, enteredUnit: 'kj' as const, enteredValue: 1250 };
    expect(typedValue(entry, 'kj')).toBe('1250');
  });

  it('gives back what a kcal owner typed, decimals included', () => {
    expect(typedValue({ kcal: 312.5, enteredUnit: 'kcal', enteredValue: 312.5 }, 'kcal')).toBe('312.5');
  });

  it('converts only when the unit was changed since', () => {
    const kjEntry = { kcal: 1250 / 4.184, enteredUnit: 'kj' as const, enteredValue: 1250 };
    expect(typedValue(kjEntry, 'kcal')).toBe('299');
    expect(typedValue({ kcal: 300, enteredUnit: 'kcal', enteredValue: 300 }, 'kj')).toBe('1255');
  });
});

describe('formAlert (the message above a form)', () => {
  it('prefers the form error', () => {
    expect(formAlert({ weekStart: 'Outside the window.', form: 'Undo the confirm first.' }, [])).toBe(
      'Undo the confirm first.',
    );
  });

  it('falls back to the first error no field shows', () => {
    const errors = { eaterIds: 'Choose at least one person.', weekStart: 'Outside the window.' };
    expect(formAlert(errors, ['eaterIds'])).toBe('Outside the window.');
  });

  it('says nothing when every error is shown by its field, or there is none', () => {
    expect(formAlert({ eaterIds: 'Choose at least one person.' }, ['eaterIds'])).toBeUndefined();
    expect(formAlert({}, [])).toBeUndefined();
  });
});

describe('workoutTime (the time on a workout row)', () => {
  const day = '2026-12-21';
  const createdAt = new Date('2026-12-23T05:10:00Z');
  const startedAt = (time: string) => workoutTime({ day, createdAt, startedAt: new Date(time) });

  it('is when a workout was logged', () => {
    expect(workoutTime({ day, createdAt, startedAt: null })).toEqual(createdAt);
  });

  it('is when a gym session began, however late it was sent', () => {
    expect(startedAt('2026-12-21T16:00:00Z')).toEqual(new Date('2026-12-21T16:00:00Z'));
    // 03:30 the next morning is still that day.
    expect(startedAt('2026-12-22T01:30:00Z')).toEqual(new Date('2026-12-22T01:30:00Z'));
  });

  it('is unknown for a gym session begun on another day, as one logged for an earlier day is', () => {
    expect(startedAt('2026-12-22T02:00:00Z')).toBeNull();
    expect(startedAt('2026-12-20T16:00:00Z')).toBeNull();
  });
});
