import type { PlanAsked } from './gym-address';
import type { GymState } from './gym-store';

/**
 * What an address that asks to start from a plan comes to. `own`: the plan's session is in progress already.
 * `inTheWay`: another one is, and has to be finished first. `waiting`: the plan's session is finished and not
 * sent yet, so the screen shows what it would without a plan. `start`: a new session.
 */
export type PlanOutcome = 'start' | 'own' | 'inTheWay' | 'waiting';

export function planOutcome({ draft, waiting }: Pick<GymState, 'draft' | 'waiting'>, asked: PlanAsked): PlanOutcome {
  if (draft?.plannedId === asked.id) return 'own';
  if (waiting.some(({ session }) => session.plannedId === asked.id)) return 'waiting';
  return draft ? 'inTheWay' : 'start';
}
