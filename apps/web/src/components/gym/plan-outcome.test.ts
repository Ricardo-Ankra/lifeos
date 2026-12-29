import { describe, expect, it } from 'vitest';
import type { GymState } from './gym-store';
import { draftOf, finished } from './gym-test-helpers';
import { planOutcome } from './plan-outcome';

const asked = { id: 'p1', name: 'Legs' };
const own = { ...draftOf('d1'), plannedId: 'p1' };
const other = { ...draftOf('d2'), plannedId: 'p2' };
const waits = [{ session: finished('s1', { plannedId: 'p1' }), refused: null }];

type Held = Pick<GymState, 'draft' | 'waiting'>;

describe('planOutcome', () => {
  it.each<[string, Held, ReturnType<typeof planOutcome>]>([
    ['nothing is in progress or waiting', { draft: null, waiting: [] }, 'start'],
    ['its own session is in progress', { draft: own, waiting: [] }, 'own'],
    ['its own is in progress and another of it waits', { draft: own, waiting: waits }, 'own'],
    ['another plan’s session is in progress', { draft: other, waiting: [] }, 'inTheWay'],
    ['a session without a plan is in progress', { draft: draftOf('d3'), waiting: [] }, 'inTheWay'],
    ['its session waits to be sent', { draft: null, waiting: waits }, 'waiting'],
    ['its session was refused', { draft: null, waiting: [{ ...waits[0], refused: 'No.' }] }, 'waiting'],
    ['its session waits while another is in progress', { draft: other, waiting: waits }, 'waiting'],
    [
      'only other sessions wait',
      { draft: null, waiting: [finished('s2'), finished('s3', { plannedId: 'p2' })].map((session) => ({ session, refused: null })) },
      'start',
    ],
  ])('when %s', (_name, held, outcome) => expect(planOutcome(held, asked)).toBe(outcome));
});
