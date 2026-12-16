import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb } from '@/db/client';
import { logUnexpected } from '@/server/errors';
import { refreshPrices } from '@/server/shop/refresh';
import { getShopServices } from '@/server/shop/services';

export const maxDuration = 300;

const BUDGET_MS = 240_000;

const digest = (value: string) => createHash('sha256').update(value).digest();

/** True when the request carries `Authorization: Bearer <CRON_SECRET>`. False whenever the secret is unset or empty. */
function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get('authorization');
  if (header === null) return false;
  // Hashing first gives both sides the same length, so the compare does not depend on the secret's length.
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) return Response.json({ error: 'Unauthorised' }, { status: 401 });
  try {
    const { client } = getShopServices();
    const { outcome, priced, notFound } = await refreshPrices(getDb(), client, {
      now: () => new Date(),
      budgetMs: BUDGET_MS,
      kind: 'daily',
    });
    return Response.json({ outcome, priced, notFound });
  } catch (err) {
    logUnexpected('Price refresh', err);
    return Response.json({ error: 'Refresh failed' }, { status: 500 });
  }
}
