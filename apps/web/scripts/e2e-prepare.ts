import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import { authOptions, readAuthSettings } from '../src/auth/auth';
import { openDb } from '../src/db/client';
import { assertSafeE2eDir } from '../src/db/e2e-dir';
import { shopSeedDay } from '../src/db/e2e-seed';
import { ingredient, planItem, planItemEater, recipe, recipeLine, user } from '../src/db/schema';
import { normaliseName } from '../src/domain/nutrition';
import { ensureOwnerEater } from '../src/server/eaters';
import { TEST_OWNER } from '../e2e/test-owner';

type Db = ReturnType<typeof openDb>['db'];

/** A raw ingredient with plain oat nutrition per 100 g, priced by the Shop tab. */
async function oatIngredient(db: Db, userId: string, name: string): Promise<string> {
  const [row] = await db
    .insert(ingredient)
    .values({
      userId,
      name,
      normName: normaliseName(name),
      state: 'raw',
      kind: 'generic',
      kcal: 379,
      proteinG: 13,
      carbsG: 68,
      fatG: 6.5,
      source: 'estimate',
    })
    .returning({ id: ingredient.id });
  return row.id;
}

/**
 * "Overnight oats" (2 portions: "240 g rolled oats" and "60 g steel cut oats"), planned for
 * breakfast on this week's Monday, or on Tuesday when today is Monday so the Today tab never
 * counts it (shopSeedDay). The owner eats it alone, so the Shop tab lists 120 g of rolled oats
 * and 30 g of steel cut oats, both in the Pantry aisle once linked.
 */
async function seedOvernightOats(db: Db, userId: string) {
  const owner = await ensureOwnerEater(db, userId);
  const rolled = await oatIngredient(db, userId, 'rolled oats');
  const steelCut = await oatIngredient(db, userId, 'steel cut oats');
  const [meal] = await db
    .insert(recipe)
    .values({ userId, name: 'Overnight oats', portions: 2, ingredientText: '240 g rolled oats, 60 g steel cut oats' })
    .returning({ id: recipe.id });
  await db.insert(recipeLine).values([
    {
      recipeId: meal.id,
      position: 0,
      sourceText: '240 g rolled oats',
      name: 'rolled oats',
      state: 'raw',
      quantity: 240,
      unit: 'g',
      grams: 240,
      ingredientId: rolled,
    },
    {
      recipeId: meal.id,
      position: 1,
      sourceText: '60 g steel cut oats',
      name: 'steel cut oats',
      state: 'raw',
      quantity: 60,
      unit: 'g',
      grams: 60,
      ingredientId: steelCut,
    },
  ]);
  const [item] = await db
    .insert(planItem)
    .values({ userId, day: shopSeedDay(new Date()), slot: 'breakfast', recipeId: meal.id, position: 0 })
    .returning({ id: planItem.id });
  await db.insert(planItemEater).values({ planItemId: item.id, eaterId: owner.id });
}

// Runs before the dev server starts: PGlite file databases are single-process, so the
// database must be fully prepared and closed before the server opens it.
async function main() {
  process.env.DATABASE_URL = '';
  const statePath = process.env.E2E_STORAGE_STATE;
  if (!statePath) throw new Error('E2E_STORAGE_STATE is not set.');
  // The directory comes from the Playwright config (argument or E2E_PGLITE_DIR), never from
  // PGLITE_DIR, which may point at real data. The guard refuses anything but our own e2e folders.
  const dir = assertSafeE2eDir(process.argv[2] ?? process.env.E2E_PGLITE_DIR, process.cwd());
  process.env.PGLITE_DIR = dir;
  rmSync(dir, { recursive: true, force: true });
  const handle = openDb();
  try {
    await handle.migrate();
    const userId = randomUUID();
    await handle.db
      .insert(user)
      .values({ id: userId, name: TEST_OWNER.name, email: TEST_OWNER.email, emailVerified: true });
    // The PWA run cannot build a meal through the UI (the fake AI is refused in a production
    // build), so it asks for one meal to be seeded: the Week tab only shows Add buttons with a meal.
    // The Shop tab needs a planned meal whose line is linked to an ingredient, so both runs seed it.
    if (process.env.E2E_SEED_MEAL === '1') {
      await handle.db.insert(recipe).values({ userId, name: 'Seeded test oats', portions: 1, ingredientText: '100 g oats' });
      await seedOvernightOats(handle.db, userId);
    }
    // testUtils mints a signed session without Google. It must never be added to
    // src/auth/auth.ts: this instance exists only inside this e2e script.
    const testAuth = betterAuth({
      ...authOptions(handle.db, readAuthSettings()),
      plugins: [testUtils()],
    });
    const { cookies } = await (await testAuth.$context).test.login({ userId });
    const state = {
      cookies: cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        expires: c.expires ?? -1,
        httpOnly: c.httpOnly ?? true,
        secure: c.secure ?? false,
        sameSite: c.sameSite ?? 'Lax',
      })),
      origins: [],
    };
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify(state, null, 2));
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
