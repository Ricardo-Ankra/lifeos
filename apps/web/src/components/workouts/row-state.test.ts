import { describe, expect, it } from 'vitest';
import type { DoneView, PlannedWorkoutView } from '@/server/planned-workouts';
import type { GymState } from '../gym/gym-store';
import { draftOf, finished } from '../gym/gym-test-helpers';
import { rowState } from './row-state';

const TODAY = '2026-12-16';
const YESTERDAY = '2026-12-15';
const TOMORROW = '2026-12-17';

const plan = (over: Partial<PlannedWorkoutView> = {}): PlannedWorkoutView => ({
  id: 'p1',
  day: TODAY,
  kind: 'gym',
  name: 'Legs',
  activity: 'weights',
  minutes: 60,
  kcal: 380,
  isEstimate: true,
  weightKg: 80,
  status: 'planned',
  done: null,
  ...over,
});
const hiit = (over: Partial<PlannedWorkoutView> = {}) => plan({ kind: 'activity', name: 'HIIT', activity: 'hiit', ...over });
const doneWith: DoneView = {
  workoutId: 'w1',
  link: 'started',
  name: 'Legs',
  day: TODAY,
  minutes: 55,
  kcal: 350,
  isEstimate: true,
  activity: 'weights',
  gymSessionId: 's1',
};

type Gym = Pick<GymState, 'draft' | 'waiting'>;
const idle: Gym = { draft: null, waiting: [] };
const inProgress = (plannedId: string): Gym => ({ draft: { ...draftOf('d1'), plannedId }, waiting: [] });
const waits = (refused: string | null, plannedId = 'p1'): Gym => ({
  draft: null,
  waiting: [{ session: finished('s1', { plannedId }), refused }],
});
const stateOf = (item: PlannedWorkoutView, gym: Gym | null = idle, queued = false) => rowState(item, TODAY, gym, queued);

describe('rowState', () => {
  it('starts a gym session today, logs a missed one, and leaves one to come alone', () => {
    expect(stateOf(plan())).toEqual({ kind: 'open', missed: false, action: 'start' });
    expect(stateOf(plan({ day: YESTERDAY }))).toEqual({ kind: 'open', missed: true, action: 'log' });
    expect(stateOf(plan({ day: TOMORROW }))).toEqual({ kind: 'open', missed: false, action: null });
  });

  it.each(['activity', 'other'] as const)('marks one of kind %s done today or when missed, and not before its day', (kind) => {
    expect(stateOf(hiit({ kind }))).toEqual({ kind: 'open', missed: false, action: 'markDone' });
    expect(stateOf(hiit({ kind, day: YESTERDAY }))).toEqual({ kind: 'open', missed: true, action: 'markDone' });
    expect(stateOf(hiit({ kind, day: TOMORROW }))).toEqual({ kind: 'open', missed: false, action: null });
  });

  it('follows its own gym session on this phone', () => {
    expect(stateOf(plan(), inProgress('p1'))).toEqual({ kind: 'inProgress' });
    expect(stateOf(plan(), waits(null))).toEqual({ kind: 'sending' });
    expect(stateOf(plan(), waits('Choose an earlier day.'))).toEqual({ kind: 'refused', sessionId: 's1' });
  });

  it('is not changed by the session of another plan, or by one without a plan', () => {
    const open = { kind: 'open', missed: false, action: 'start' };
    for (const gym of [inProgress('p2'), waits(null, 'p2'), waits('No.', 'p2'), { draft: draftOf('d1'), waiting: [] }]) {
      expect(stateOf(plan(), gym)).toEqual(open);
    }
  });

  it('shows what the server knows until the phone’s sessions are read', () => {
    expect(stateOf(plan(), null)).toEqual({ kind: 'open', missed: false, action: 'start' });
    expect(stateOf(plan({ status: 'skipped' }), null)).toEqual({ kind: 'skipped' });
  });

  it('is skipped, unless a change to it waits or its session is on the phone', () => {
    const skipped = plan({ status: 'skipped' });
    expect(stateOf(skipped)).toEqual({ kind: 'skipped' });
    // Not missed: it was skipped on purpose.
    expect(stateOf(plan({ status: 'skipped', day: YESTERDAY }))).toEqual({ kind: 'skipped' });
    expect(stateOf(skipped, idle, true)).toEqual({ kind: 'queued' });
    expect(stateOf(skipped, inProgress('p1'))).toEqual({ kind: 'inProgress' });
    expect(stateOf(plan(), idle, true)).toEqual({ kind: 'queued' });
  });

  it('is done before anything else', () => {
    const done = plan({ status: 'done', done: doneWith });
    for (const gym of [idle, inProgress('p1'), waits(null), waits('No.'), null]) {
      expect(stateOf(done, gym, true)).toEqual({ kind: 'done' });
    }
  });
});
