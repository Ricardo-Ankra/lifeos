import { afterEach, describe, expect, it } from 'vitest';
import { profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { ValidationError } from '@/server/errors';
import { setup } from '@/server/test-helpers';
import { prepareWorkout } from '@/server/workouts';
import { estimateFor, readFigures, readNameAndDays, typedFigures } from './figures';

const hiit = { activity: 'hiit', weightKg: 80 };

describe('readFigures', () => {
  it.each([
    [{ minutes: '30', kcal: '' }, hiit, { figures: { minutes: 30 } }],
    [{ minutes: '30', kcal: '312,5' }, hiit, { figures: { minutes: 30, kcal: 312.5 } }],
    [{ minutes: '30,5', kcal: '' }, hiit, { errors: { minutes: 'Duration must be a whole number of minutes.' } }],
    [
      { minutes: '', kcal: '5001' },
      hiit,
      {
        errors: {
          minutes: 'Duration must be from 1 to 1,440 minutes.',
          kcal: 'Calories burned must be from 0 to 5,000 kcal.',
        },
      },
    ],
    [{ minutes: '600', kcal: '' }, hiit, { errors: { minutes: 'That is too long to estimate. Enter the energy yourself.' } }], // 5,600
    [
      { minutes: '30', kcal: '' },
      { activity: 'hiit', weightKg: null },
      { errors: { kcal: 'Add your weight in Settings to get an estimate, or enter the energy.' } },
    ],
    [{ minutes: '30', kcal: '' }, { activity: null, weightKg: 80 }, { errors: { kcal: 'Enter the energy.' } }],
  ])('%o', (typed, about, expected) => expect(readFigures(typed, about)).toEqual(expected));
});

describe('typedFigures', () => {
  it('fills in a typed burn, and leaves an estimate or none at all blank', () => {
    expect(typedFigures({ minutes: 45, kcal: 312.5, isEstimate: false })).toEqual({ minutes: '45', kcal: '312.5' });
    expect(typedFigures({ minutes: 45, kcal: 0, isEstimate: false })).toEqual({ minutes: '45', kcal: '0' });
    expect(typedFigures({ minutes: 45, kcal: 420, isEstimate: true })).toEqual({ minutes: '45', kcal: '' });
    expect(typedFigures({ minutes: 45, kcal: null, isEstimate: true })).toEqual({ minutes: '45', kcal: '' });
  });
});

describe('estimateFor', () => {
  it('estimates as the minutes are typed', () => {
    expect(estimateFor('hiit', 80, '45')).toBe(420);
    expect(estimateFor('hiit', 80, '')).toBeNull();
  });

  it.each([
    ['hiit', 80, '30,5'],
    ['hiit', 80, '0'],
    ['hiit', 80, '600'],
    ['hiit', null, '45'],
    [null, 80, '45'],
  ])('has nothing to show for %s, %s kg, "%s" minutes', (activity, weightKg, minutes) => {
    expect(estimateFor(activity, weightKg, minutes)).toBeNull();
  });
});

// What waits without a connection is checked by the phone alone, so the phone must agree with the server.
describe('the phone and the server', () => {
  afterEach(closeTestDbs);

  it('refuse the same figures, in the same words', async () => {
    const { db, userId } = await setup();
    await db.insert(profile).values({ userId, startWeightKg: 80 });
    const now = new Date('2026-12-16T13:00:00Z');
    for (const minutes of ['', '0', '0,5', '1', '30,5', '535', '600', '1440', '1441', '1440,5']) {
      for (const kcal of ['', '0', '5000', '5000,5', '-1', 'lots']) {
        const phone = readFigures({ minutes, kcal }, hiit);
        const sent = {
          minutes: Number(minutes === '' ? 'x' : minutes.replace(',', '.')),
          ...(kcal === '' ? {} : { kcal: Number(kcal.replace(',', '.')) }),
        };
        const server = await prepareWorkout(db, userId, { name: '', activity: 'hiit', ...sent }, now).then(
          () => ({}),
          (e) => (e as ValidationError).fields,
        );
        expect({ minutes, kcal, errors: 'errors' in phone ? phone.errors : {} }).toEqual({ minutes, kcal, errors: server });
      }
    }
  });
});

describe('readNameAndDays', () => {
  const days = ['2026-12-28'];

  it.each([
    ['gym', 'Legs', days, {}],
    ['other', 'Padel', days, {}],
    // A workout named after an activity needs no name of its own.
    ['activity', '', days, {}],
    ['gym', '  ', days, { name: 'Enter a name.' }],
    ['other', '', days, { name: 'Enter a name, or choose an activity.' }],
    ['activity', '', [], { days: 'Choose from 1 to 7 days.' }],
    ['gym', '', [], { name: 'Enter a name.', days: 'Choose from 1 to 7 days.' }],
  ] as const)('%s named "%s" on %j gives %j', (kind, name, ticked, errors) => {
    expect(readNameAndDays({ kind, name, days: [...ticked] })).toEqual(errors);
  });
});
