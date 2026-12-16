import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, ValidationError } from '@/server/errors';

// The queue decides retry or drop from what the real actions return, so these run the
// actions themselves with only the database work replaced.
const setMark = vi.fn();
const confirmPlanItem = vi.fn();
const skipPlanItem = vi.fn();

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/shop/list', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/shop/list')>()),
  setMark: (...args: unknown[]) => setMark(...args),
}));
vi.mock('@/server/plan-log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/plan-log')>()),
  confirmPlanItem: (...args: unknown[]) => confirmPlanItem(...args),
  skipPlanItem: (...args: unknown[]) => skipPlanItem(...args),
}));

import { setMarkAction } from '@/app/(app)/shop/actions';
import { confirmPlanItemAction, skipPlanItemAction } from '@/app/(app)/week/actions';
import { outcomeOf } from './offline-queue';

afterEach(() => vi.restoreAllMocks());

const actions = [
  ['setMarkAction', setMark, () => setMarkAction('2026-12-14', 'oats', { ticked: true })],
  ['confirmPlanItemAction', confirmPlanItem, () => confirmPlanItemAction('p1')],
  ['skipPlanItemAction', skipPlanItem, () => skipPlanItemAction('p1')],
] as const;

describe.each(actions)('%s, as the offline queue reads it', (_name, server, action) => {
  it('is done when the change goes through', async () => {
    server.mockResolvedValueOnce(undefined);
    expect(outcomeOf(await action())).toBe('ok');
  });

  it('is dropped when its target is gone or the change is refused', async () => {
    server.mockRejectedValueOnce(new NotFoundError('Planned meal'));
    expect(outcomeOf(await action())).toBe('gone');
    server.mockRejectedValueOnce(new ValidationError({ form: 'Undo the skip first.' }));
    expect(outcomeOf(await action())).toBe('gone');
  });

  it('is tried again after an unexpected server error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    server.mockRejectedValueOnce(new Error('connection lost'));
    expect(outcomeOf(await action())).toBe('retry');
  });
});
