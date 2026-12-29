import { describe, expect, it } from 'vitest';
import {
  bestsByKey,
  longestRun,
  newBests,
  runActivity,
  shortTimes,
  STATION_INFO,
  STATIONS,
  timesRows,
  trendOf,
  variationsOf,
  type DatedResult,
  type TimedResult,
} from './timed';

const run = (metres: number, seconds: number): TimedResult => ({
  event: 'run', metres, reps: null, weightKg: null, division: null, seconds,
});
const push = (metres: number, weightKg: number, seconds: number): TimedResult => ({
  event: 'sled-push', metres, reps: null, weightKg, division: null, seconds,
});
const sim = (division: 'men-open' | 'women-pro', seconds: number): TimedResult => ({
  event: 'sim', metres: null, reps: null, weightKg: null, division, seconds,
});
const on = (day: string, result: TimedResult, at = '10:00'): DatedResult => ({
  ...result, id: `${day}-${at}-${result.seconds}`, day, at: `${day}T${at}`, workoutId: `w-${day}-${at}`,
});
const labels = (r: TimedResult) => variationsOf(r).map((v) => v.label);

describe('stations', () => {
  it('holds the race order and the 2026/27 singles figures', () => {
    expect(STATIONS).toEqual([
      'skierg', 'sled-push', 'sled-pull', 'burpee-broad-jumps', 'row', 'farmers-carry', 'sandbag-lunges', 'wall-balls',
    ]);
    const table = STATIONS.map((s) => {
      const { standard, measure, weights } = STATION_INFO[s];
      return [standard, measure, ...(weights ? [weights['women-open'], weights['women-pro'], weights['men-open'], weights['men-pro']] : [])];
    });
    expect(table).toEqual([
      [1000, 'metres'],
      [50, 'metres', 102, 152, 152, 202],
      [50, 'metres', 78, 103, 103, 153],
      [80, 'metres'],
      [1000, 'metres'],
      [200, 'metres', 16, 24, 24, 32],
      [100, 'metres', 10, 20, 20, 30],
      [100, 'reps', 4, 6, 6, 9],
    ]);
  });
});

describe('variationsOf', () => {
  it('counts a run for a distance it covers with at most 3 per cent to spare', () => {
    expect(labels(run(5000, 1500))).toEqual(['5 km']);
    expect(labels(run(5150, 1500))).toEqual(['5 km']);
    expect(labels(run(5151, 1500))).toEqual([]);
    // Short of the distance never counts as having run it.
    expect(labels(run(4990, 1500))).toEqual([]);
    expect(labels(run(21100, 6000))).toEqual(['Half marathon']);
    expect(labels(run(42200, 14000))).toEqual(['Marathon']);
  });

  it('keeps station results apart by distance and weight', () => {
    expect(labels(push(50, 152, 150))).toEqual(['50 m at 152 kg']);
    expect(variationsOf(push(50, 152, 1))[0].key).not.toBe(variationsOf(push(50, 102, 1))[0].key);
    expect(variationsOf(push(50, 152, 1))[0].key).not.toBe(variationsOf(push(25, 152, 1))[0].key);
    expect(labels({ ...push(200, 24, 90), event: 'farmers-carry' })).toEqual(['200 m at 2 x 24 kg']);
    expect(labels({ ...push(1000, 0, 90), event: 'row', weightKg: null })).toEqual(['1,000 m']);
    expect(labels({ event: 'wall-balls', metres: null, reps: 100, weightKg: 6, division: null, seconds: 300 })).toEqual(['100 reps at 6 kg']);
  });

  it('keeps sims apart by division', () => {
    expect(labels(sim('men-open', 5400))).toEqual(['Men Open']);
  });
});

describe('bests', () => {
  it('keeps the fastest, and the earlier day when equal', () => {
    const bests = bestsByKey([on('2026-12-10', run(5000, 1500)), on('2026-12-12', run(5020, 1480)), on('2026-12-14', run(5000, 1480))]);
    expect([...bests.values()].map((b) => [b.label, b.best.seconds, b.best.day, b.latest])).toEqual([
      ['5 km', 1480, '2026-12-12', '2026-12-14'],
    ]);
  });

  it('finds the longest run, the earlier when equal', () => {
    expect(longestRun([on('2026-12-10', run(8000, 2500)), on('2026-12-12', run(12400, 4000)), on('2026-12-13', run(12400, 3900))])?.day).toBe('2026-12-12');
    expect(longestRun([on('2026-12-10', push(50, 152, 100))])).toBeNull();
  });

  it('announces only what beats an earlier time', () => {
    const before = [on('2026-12-10', run(5000, 1500)), on('2026-12-10', push(50, 152, 150))];
    expect(newBests(before, [run(5000, 1499)])).toEqual(['5 km run']);
    expect(newBests(before, [run(5000, 1500)])).toEqual([]);
    // A first time has nothing to beat.
    expect(newBests(before, [run(10000, 3000)])).toEqual([]);
    // Several in one session are one new best.
    expect(newBests(before, [push(50, 152, 149), push(50, 152, 140), push(50, 102, 60)])).toEqual(['Sled push, 50 m at 152 kg']);
    expect(newBests([on('2026-12-10', sim('men-open', 5400))], [sim('men-open', 5300)])).toEqual(['Hyrox sim, Men Open']);
  });
});

describe('timesRows', () => {
  it('lists runs by distance, then sims, then each station at what was done last', () => {
    const rows = timesRows([
      on('2026-12-01', push(50, 152, 150)),
      on('2026-12-05', push(25, 102, 40)),
      on('2026-12-02', run(10100, 3000)),
      on('2026-12-03', run(5000, 1500)),
      on('2026-12-04', sim('men-open', 5400)),
    ]);
    expect(rows.map((r) => [r.event, r.label, r.best.seconds])).toEqual([
      ['run', '5 km', 1500],
      ['run', '10 km', 3000],
      ['sim', 'Men Open', 5400],
      ['sled-push', '25 m at 102 kg', 40],
    ]);
  });
});

describe('trendOf', () => {
  it('takes the variation done on the most days, one point a day at its fastest', () => {
    const trend = trendOf([
      on('2026-12-05', push(50, 152, 140)),
      on('2026-12-01', push(50, 152, 150)),
      on('2026-12-05', push(50, 152, 145), '11:00'),
      on('2026-12-06', push(25, 152, 60)),
    ]);
    expect(trend).toEqual({
      label: '50 m at 152 kg',
      points: [{ day: '2026-12-01', value: 150 }, { day: '2026-12-05', value: 140 }],
    });
    expect(trendOf([])).toBeNull();
  });
});

describe('runActivity', () => {
  it('goes by pace', () => {
    expect(runActivity(5000, 5 * 405)).toBe('run');
    expect(runActivity(5000, 5 * 406)).toBe('jog');
    expect(runActivity(5000, 5 * 600)).toBe('jog');
    expect(runActivity(5000, 5 * 601)).toBe('brisk-walk');
  });
});

describe('shortTimes', () => {
  it('leads with the 5 km, the 10 km and the latest sim, then what was done last', () => {
    const rows = timesRows([
      on('2026-12-15', run(1000, 250)),
      on('2026-12-01', run(5000, 1500)),
      on('2026-12-02', run(10_000, 3000)),
      on('2026-12-03', sim('men-open', 5400)),
      on('2026-12-04', sim('women-pro', 5500)),
      on('2026-12-16', push(50, 152, 150)),
    ]);
    expect(shortTimes(rows, 5).map((r) => r.label)).toEqual(['5 km', '10 km', 'Women Pro', '50 m at 152 kg', '1 km']);
  });
});
