import type { Day } from '@/domain/dates';
import { normaliseName } from '@/domain/nutrition';
import type { PlannedWorkoutView } from '@/server/planned-workouts';
import type { GymState, Waiting } from '../gym/gym-store';

/**
 * What a planned workout's row shows and offers. `sending` and `refused` are its finished gym session, or one that
 * will tick it off by name, which this page does not have from the server yet. `queued` is a Mark done or a Skip
 * that waits for a connection. `action` is null before its day.
 */
export type RowState =
  | { kind: 'done' }
  | { kind: 'inProgress' }
  | { kind: 'sending' }
  | { kind: 'refused'; sessionId: string }
  | { kind: 'queued' }
  | { kind: 'skipped' }
  | { kind: 'open'; missed: boolean; action: 'start' | 'log' | 'markDone' | null };

const finishedState = ({ session, refused }: Waiting): RowState =>
  refused === null ? { kind: 'sending' } : { kind: 'refused', sessionId: session.id };

/**
 * `today` is the day it is by now, and `drawnAt` when the server drew the page, by its own clock. `gym` is what this
 * phone holds, null while the server draws.
 */
export function rowState(
  item: PlannedWorkoutView,
  { today, drawnAt }: { today: Day; drawnAt: number },
  gym: Pick<GymState, 'draft' | 'waiting' | 'results'> | null,
  queued: boolean,
): RowState {
  if (item.status === 'done') return { kind: 'done' };
  if (gym?.draft?.plannedId === item.id) return { kind: 'inProgress' };
  const finished = gym?.waiting.find(({ session }) => session.plannedId === item.id);
  if (finished) return finishedState(finished);
  // Sent, but the page is from before that. One drawn since says for itself whether the plan is done.
  const sent = Object.values(gym?.results ?? {});
  if (sent.some((s) => s.plannedId === item.id && s.answeredAt > drawnAt)) return { kind: 'sending' };
  if (queued) return { kind: 'queued' };
  if (item.status === 'skipped') return { kind: 'skipped' };
  // Not started from a plan, but the server ticks this one off by its day and name, unless it is skipped. Marking
  // it done as well would count the workout twice.
  const named = gym?.waiting.find(
    ({ session }) =>
      session.plannedId === undefined &&
      session.day === item.day &&
      normaliseName(session.name) === normaliseName(item.name),
  );
  if (named) return finishedState(named);
  const missed = item.day < today;
  if (item.day > today) return { kind: 'open', missed, action: null };
  if (item.kind !== 'gym') return { kind: 'open', missed, action: 'markDone' };
  return { kind: 'open', missed, action: missed ? 'log' : 'start' };
}
