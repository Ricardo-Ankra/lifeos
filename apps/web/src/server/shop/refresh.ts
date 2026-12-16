import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredientProduct, priceRun, product, shopCategory, type Shop } from '@/db/schema';
import { ShopBlockedError, ShopUnavailableError, type ShopClient } from '@/shops/woolworths/client';
import { describeError } from '../errors';
import { upsertProducts } from './catalogue';

export type RefreshOutcome = 'ok' | 'blocked' | 'error' | 'skipped';
export type RefreshResult = { runId: string; outcome: RefreshOutcome; priced: number; notFound: number };

const SHOP: Shop = 'woolworths';
const HOUR_MS = 3_600_000;
const STALE_MS = 20 * HOUR_MS;
const OVERLAP_MS = 10 * 60_000;
const LIST_MAX_AGE_MS = 7 * 24 * HOUR_MS;
/** Held for the length of the check-and-insert transaction, so two starts cannot both pass the check. */
const RUN_LOCK_KEY = '4100704001';

/**
 * A shopCategory row with this path records when the category list was last read. The sitemap has no
 * timestamp of its own. The path is not under food-south-africa, so aisleOf says Other and it is never
 * a link candidate.
 */
export const SITEMAP_SENTINEL = 'sitemap:food';

type Skipped = { skipped: 'robots' | 'gone' };

/** The run's message when robots.txt refused every category and product page it tried. */
export const ROBOTS_REFUSED_MESSAGE = 'robots.txt now disallows the pages prices come from.';

/** Runs one shop request. A path robots disallows, or a page that is gone (404 or 410), is reported, not thrown. */
async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | Skipped> {
  try {
    return { value: await fn() };
  } catch (err) {
    if (err instanceof ShopBlockedError && err.reason === 'robots') return { skipped: 'robots' };
    if (err instanceof ShopUnavailableError && (err.status === 404 || err.status === 410)) return { skipped: 'gone' };
    throw err;
  }
}

/**
 * Atomically checks that no run started in the last 10 minutes is still running, and inserts the new
 * 'running' row. Returns the new run's id, or the id of the run in the way. Older 'running' rows are
 * closed as errors, since a run that long has died.
 */
async function openRun(
  db: Db,
  kind: 'daily' | 'manual',
  now: Date,
): Promise<{ runId: string; skipped: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${sql.raw(RUN_LOCK_KEY)})`);
    const cutoff = new Date(now.getTime() - OVERLAP_MS);
    const [active] = await tx
      .select({ id: priceRun.id })
      .from(priceRun)
      .where(and(eq(priceRun.shop, SHOP), eq(priceRun.outcome, 'running'), gt(priceRun.startedAt, cutoff)))
      .limit(1);
    if (active) return { runId: active.id, skipped: true };
    await tx
      .update(priceRun)
      .set({ outcome: 'error', finishedAt: now, message: 'The run did not finish.' })
      .where(and(eq(priceRun.shop, SHOP), eq(priceRun.outcome, 'running'), lte(priceRun.startedAt, cutoff)));
    const [row] = await tx
      .insert(priceRun)
      .values({ shop: SHOP, kind, startedAt: now, outcome: 'running' })
      .returning({ id: priceRun.id });
    return { runId: row.id, skipped: false };
  });
}

type DueProduct = { id: string; shopProductId: string; pagePath: string; categoryPath: string | null };

/**
 * Products any owner has linked that were never checked, last checked over 20 hours ago, or carry a
 * typed price, which the next refresh replaces whenever it was typed; oldest first.
 */
async function dueProducts(db: Db, now: Date): Promise<DueProduct[]> {
  const cutoff = new Date(now.getTime() - STALE_MS);
  return db
    .select({
      id: product.id,
      shopProductId: product.shopProductId,
      pagePath: product.pagePath,
      categoryPath: product.categoryPath,
      checkedAt: product.checkedAt,
    })
    .from(product)
    .innerJoin(ingredientProduct, eq(ingredientProduct.productId, product.id))
    .where(
      and(
        eq(product.shop, SHOP),
        or(isNull(product.checkedAt), lt(product.checkedAt, cutoff), eq(product.priceSource, 'typed')),
      ),
    )
    .groupBy(product.id)
    // Products already marked not seen go last, so dead links cannot use up the budget before live ones.
    .orderBy(sql`(${product.notSeenSince} is not null)`, sql`${product.checkedAt} asc nulls first`);
}

/**
 * Reprices the products owners have linked, politely, with the one `client` for every request. Stops
 * starting requests after `budgetMs`; the next run carries on. A Woolworths-side block ends the run as
 * 'blocked' and a failure as 'error', both keeping the prices already written. A path robots.txt
 * disallows is skipped, because we chose not to request it; but a run in which robots.txt refused
 * every category and product page it tried ends as 'blocked', so it never reads as prices updated.
 * The client reads robots.txt again at the start of each run.
 */
export async function refreshPrices(
  db: Db,
  client: ShopClient,
  opts: { now: () => Date; budgetMs: number; kind: 'daily' | 'manual' },
): Promise<RefreshResult> {
  const startedAt = opts.now();
  const { runId, skipped } = await openRun(db, opts.kind, startedAt);
  if (skipped) return { runId, outcome: 'skipped', priced: 0, notFound: 0 };
  client.refreshRules();

  let priced = 0;
  let notFound = 0;
  // Category and product page requests tried, and how many of them robots.txt refused.
  let attempted = 0;
  let robotsSkipped = 0;
  let outcome: Exclude<RefreshOutcome, 'skipped'> = 'ok';
  let message: string | null = null;
  const overBudget = () => opts.now().getTime() - startedAt.getTime() >= opts.budgetMs;

  async function tried<T>(fn: () => Promise<T>): Promise<{ value: T } | Skipped> {
    attempted += 1;
    const res = await attempt(fn);
    if ('skipped' in res && res.skipped === 'robots') robotsSkipped += 1;
    return res;
  }

  async function markGone(p: DueProduct): Promise<void> {
    await db
      .update(product)
      .set({ notSeenSince: opts.now() })
      .where(and(eq(product.id, p.id), isNull(product.notSeenSince)));
    notFound += 1;
  }

  try {
    const groups = new Map<string | null, DueProduct[]>();
    for (const p of await dueProducts(db, startedAt)) {
      groups.set(p.categoryPath, [...(groups.get(p.categoryPath) ?? []), p]);
    }

    let stopped = false;
    groups: for (const [path, group] of groups) {
      let rest = group;
      if (path !== null) {
        if (overBudget()) {
          stopped = true;
          break;
        }
        const res = await tried(() => client.getCategory(path));
        // A skipped category (robots or gone) leaves `rest` as the whole group, so each product is tried from its own page.
        if (!('skipped' in res)) {
          const { products } = res.value;
          await upsertProducts(db, SHOP, products, path, opts.now());
          priced += products.filter((p) => p.priceCents !== null).length;
          const seen = new Set(products.map((p) => p.shopProductId));
          rest = group.filter((p) => !seen.has(p.shopProductId));
        }
      }
      for (const p of rest) {
        if (overBudget()) {
          stopped = true;
          break groups;
        }
        const res = await tried(() => client.getProduct(p.pagePath));
        if ('skipped' in res) {
          if (res.skipped === 'gone') await markGone(p);
          continue;
        }
        const found = res.value.product;
        if (!found) {
          await markGone(p);
          continue;
        }
        await upsertProducts(db, SHOP, [found], p.categoryPath, opts.now());
        if (found.priceCents !== null) priced += 1;
      }
    }

    if (attempted > 0 && robotsSkipped === attempted) {
      outcome = 'blocked';
      message = ROBOTS_REFUSED_MESSAGE;
    } else if (stopped) {
      message = 'Stopped at the time budget. The next run carries on.';
    } else if (!overBudget()) {
      await refreshCategoryList(db, client, opts.now);
    }
  } catch (err) {
    // The shop errors' own messages hold only statuses and URLs, never the owner's text.
    if (err instanceof ShopBlockedError) {
      outcome = 'blocked';
      message = err.message;
    } else if (err instanceof ShopUnavailableError) {
      outcome = 'error';
      message = err.message;
    } else {
      outcome = 'error';
      message = describeError(err);
    }
  }

  await db
    .update(priceRun)
    .set({ outcome, finishedAt: opts.now(), priced, notFound, message })
    .where(eq(priceRun.id, runId));
  return { runId, outcome, priced, notFound };
}

/** Reads the food category list when it has not been read in 7 days, keeping what known categories hold. */
async function refreshCategoryList(db: Db, client: ShopClient, nowOf: () => Date): Promise<void> {
  const [sentinel] = await db
    .select({ checkedAt: shopCategory.checkedAt })
    .from(shopCategory)
    .where(and(eq(shopCategory.shop, SHOP), eq(shopCategory.path, SITEMAP_SENTINEL)));
  if (sentinel?.checkedAt && nowOf().getTime() - sentinel.checkedAt.getTime() <= LIST_MAX_AGE_MS) return;
  const res = await attempt(() => client.getFoodCategories());
  if ('skipped' in res) return;
  const paths = res.value.filter((p) => p !== SITEMAP_SENTINEL);
  const now = nowOf();
  await db.transaction(async (tx) => {
    if (paths.length > 0) {
      await tx
        .insert(shopCategory)
        .values(paths.map((path) => ({ shop: SHOP, path, checkedAt: null, results: null })))
        .onConflictDoNothing();
    }
    await tx
      .insert(shopCategory)
      .values({ shop: SHOP, path: SITEMAP_SENTINEL, checkedAt: now, results: null })
      .onConflictDoUpdate({
        target: [shopCategory.shop, shopCategory.path],
        set: { checkedAt: now },
      });
  });
}

export type LatestRuns = {
  lastOk: Date | null;
  last: {
    kind: 'daily' | 'manual';
    outcome: 'running' | 'ok' | 'blocked' | 'error';
    finishedAt: Date;
    priced: number;
    notFound: number;
    message: string | null;
  } | null;
};

/** The last finished run and the last finished 'ok' run. Runs still running, or with no finish time, are ignored. */
export async function latestRuns(db: Db): Promise<LatestRuns> {
  const finished = and(eq(priceRun.shop, SHOP), isNotNull(priceRun.finishedAt));
  const [ok] = await db
    .select({ at: priceRun.finishedAt })
    .from(priceRun)
    .where(and(finished, eq(priceRun.outcome, 'ok')))
    .orderBy(desc(priceRun.finishedAt))
    .limit(1);
  const [last] = await db
    .select({
      kind: priceRun.kind,
      outcome: priceRun.outcome,
      finishedAt: priceRun.finishedAt,
      priced: priceRun.priced,
      notFound: priceRun.notFound,
      message: priceRun.message,
    })
    .from(priceRun)
    .where(and(finished, inArray(priceRun.outcome, ['ok', 'blocked', 'error'])))
    .orderBy(desc(priceRun.finishedAt))
    .limit(1);
  return {
    lastOk: ok?.at ?? null,
    last: last ? { ...last, finishedAt: last.finishedAt as Date } : null,
  };
}
