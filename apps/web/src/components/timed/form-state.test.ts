import { describe, expect, it } from 'vitest';
import type { PlacedResult } from '@/domain/timed';
import { addRow, blankForm, chooseEvent, formOf, readForm, SIM_SLOTS, stillWrong, type TimedForm } from './form-state';

const DAY = '2026-12-16';
const ID = '00000000-0000-4000-8000-000000000001';
const form = (over: Partial<TimedForm> = {}): TimedForm => ({ ...blankForm(DAY), ...over });
const read = (over: Partial<TimedForm>) => readForm(form(over), { id: ID });
const none = { metres: null, reps: null, weightKg: null, division: null };

describe('readForm', () => {
  it('reads a run, with a comma in its distance and its fastest parts', () => {
    expect(read({ distance: '8,2', time: '48:10', fastest: { 5000: '28:30', 1000: '' }, kcal: ' ' })).toEqual({
      input: {
        id: ID, kind: 'run', day: DAY, name: '',
        results: [
          { ...none, event: 'run', metres: 8200, seconds: 2890, position: 0 },
          { ...none, event: 'run', metres: 5000, seconds: 1710, position: 1 },
        ],
      },
    });
  });

  it('leaves out a fastest part the run no longer reaches', () => {
    const result = read({ distance: '4', time: '20:00', fastest: { 5000: '28:30', 1000: '4:40' } });
    expect('input' in result && result.input.results.map((r) => r.metres)).toEqual([4000, 1000]);
  });

  it('reads a session, each row by its own measure', () => {
    const rows = [
      { id: 1, event: 'wall-balls' as const, amount: '100', weight: '6', time: '5:10' },
      { id: 2, event: 'row' as const, amount: '500', weight: '9', time: '1:58' },
      { id: 3, event: 'run' as const, amount: '1000', weight: '', time: '4:50' },
    ];
    expect(read({ kind: 'hyrox', minutes: '55', kcal: '610', rows })).toEqual({
      input: {
        id: ID, kind: 'hyrox', day: DAY, name: '', minutes: 55, kcal: 610,
        results: [
          { ...none, event: 'wall-balls', reps: 100, weightKg: 6, seconds: 310, position: 0 },
          { ...none, event: 'row', metres: 500, seconds: 118, position: 1 },
          { ...none, event: 'run', metres: 1000, seconds: 290, position: 2 },
        ],
      },
    });
  });

  it('gives a sim its splits at the race figures of its division', () => {
    const result = read({ kind: 'sim', division: 'men-open', time: '1:30:00', splits: { 1: '4:50', 4: '2:40', 16: '5:00' } });
    expect('input' in result && result.input.results).toEqual([
      { ...none, event: 'sim', division: 'men-open', seconds: 5400, position: 0 },
      { ...none, event: 'run', metres: 1000, seconds: 290, position: 1 },
      { ...none, event: 'sled-push', metres: 50, weightKg: 152, seconds: 160, position: 4 },
      { ...none, event: 'wall-balls', reps: 100, weightKg: 6, seconds: 300, position: 16 },
    ]);
  });

  it('needs a day, which a phone lets you clear', () => {
    expect(read({ distance: '5', time: '25:00', day: '' })).toEqual({ errors: { day: 'Choose the day.' } });
  });

  it('says everything that is wrong at once, each under its own box', () => {
    expect(read({ distance: '', time: '4:75', fastest: {} })).toEqual({
      errors: { distance: 'Enter a distance up to 200 km.', time: 'Enter the time, such as 24:31.' },
    });
    const rows = [{ id: 7, event: 'sled-push' as const, amount: '', weight: 'x', time: '' }];
    const wrong = read({ kind: 'hyrox', rows });
    expect('errors' in wrong && Object.keys(wrong.errors).sort()).toEqual(['minutes', 'row-7-amount', 'row-7-time', 'row-7-weight']);
    expect(read({ kind: 'hyrox', minutes: '50', rows: [] })).toEqual({ errors: { rows: 'Add at least one time.' } });
    const sim = read({ kind: 'sim', splits: { 3: '9:99' } });
    expect('errors' in sim && Object.keys(sim.errors).sort()).toEqual(['division', 'split-3', 'time']);
  });
});

it('takes a message away once its box is right, and adds none', () => {
  const shown = { distance: 'x', time: 'x', results: 'said by the server' };
  expect(Object.keys(stillWrong(shown, form({ distance: '5' })))).toEqual(['time']);
  expect(stillWrong({ time: 'x' }, form({ time: '24:00' }))).toEqual({});
});

describe('rows', () => {
  it('start from the last time a station was done, else from the race', () => {
    const last = { 'sled-push': { metres: 25, reps: null, weightKg: 102 } };
    expect(chooseEvent({ id: 1, event: 'row', amount: '9', weight: '9', time: '1:00' }, 'sled-push', last)).toEqual({
      id: 1, event: 'sled-push', amount: '25', weight: '102', time: '1:00',
    });
    // The race's weight depends on the division, so it is not guessed.
    expect(chooseEvent({ id: 1, event: 'row', amount: '', weight: '', time: '' }, 'wall-balls', {})).toMatchObject({ amount: '100', weight: '' });
    expect(chooseEvent({ id: 1, event: 'row', amount: '', weight: '', time: '' }, 'run', {})).toMatchObject({ amount: '1000', weight: '' });
  });

  it('are added after the last one, as the next station of the race', () => {
    const one = addRow([], {});
    const two = addRow(one, {});
    expect(two.map((r) => [r.id, r.event])).toEqual([[1, 'skierg'], [2, 'sled-push']]);
  });
});

it('has a run before each station in a sim', () => {
  expect(SIM_SLOTS).toHaveLength(16);
  expect(SIM_SLOTS.slice(0, 4).map((s) => [s.position, s.label])).toEqual([[1, 'Run 1'], [2, 'SkiErg'], [3, 'Run 2'], [4, 'Sled push']]);
});

it('opens a saved workout as it was typed', () => {
  const opened = (kind: 'run' | 'hyrox' | 'sim', results: PlacedResult[]) => {
    const saved = { id: ID, kind, name: 'Mine', ownName: true, day: DAY, minutes: 60, kcal: 500, isEstimate: true, results, newBests: [] };
    const again = readForm(formOf(saved), { id: ID });
    return 'input' in again ? again.input : again;
  };
  const cases = [
    read({ distance: '8.2', time: '48:10', fastest: { 5000: '28:30' }, name: 'Mine' }),
    read({ kind: 'hyrox', minutes: '60', name: 'Mine', rows: [{ id: 1, event: 'farmers-carry', amount: '200', weight: '22.5', time: '1:40' }] }),
    read({ kind: 'sim', division: 'women-pro', name: 'Mine', time: '1:30:00', splits: { 4: '2:40' } }),
  ];
  for (const typed of cases) {
    if (!('input' in typed)) throw new Error(JSON.stringify(typed.errors));
    expect(opened(typed.input.kind, typed.input.results)).toEqual(typed.input);
  }
});
