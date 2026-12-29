import type { Day } from '@/domain/dates';
import type { PlannedWorkoutView } from '@/server/planned-workouts';
import type { GymState } from '../gym/gym-store';

/**
 * What a planned workout's row shows and offers. `sending` and `refused` are its finished gym session, still on
 * this phone. `queued` is a Mark done or a Skip that waits for a connection. `action` is null before its day.
 */
export type RowState =
  | { kind: 'done' }
  | { kind: 'inProgress' }
  | { kind: 'sending' }
  | { kind: 'refused'; sessionId: string }
  | { kind: 'queued' }
  | { kind: 'skipped' }
  | { kind: 'open'; missed: boolean; action: 'start' | 'log' | 'markDone' | null };

/** `gym` is what this phone holds, null while the server draws the page. */
export function rowState(
  item: PlannedWorkoutView,
  today: Day,
  gym: Pick<GymState, 'draft' | 'waiting'> | null,
  queued: boolean,
): RowState {
  if (item.status === 'done') return { kind: 'done' };
  if (gym?.draft?.plannedId === item.id) return { kind: 'inProgress' };
  const finished = gym?.waiting.find(({ session }) => session.plannedId === item.id);
  if (finished) return finished.refused === null ? { kind: 'sending' } : { kind: 'refused', sessionId: finished.session.id };
  if (queued) return { kind: 'queued' };
  if (item.status === 'skipped') return { kind: 'skipped' };
  const missed = item.day < today;
  if (item.day > today) return { kind: 'open', missed, action: null };
  if (item.kind !== 'gym') return { kind: 'open', missed, action: 'markDone' };
  return { kind: 'open', missed, action: missed ? 'log' : 'start' };
}
