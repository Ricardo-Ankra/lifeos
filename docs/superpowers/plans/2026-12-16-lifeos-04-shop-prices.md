# LifeOS Plan 4: Shopping List with Woolworths Prices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The week plan becomes a Shop tab listing every ingredient as Woolworths packs with prices refreshed each morning by the app, products linked once per ingredient, label nutrition replacing AI estimates, and ticks that work offline.

**Architecture:** New tables for products, links, marks, price runs and cached categories, plus nullable cooked-to-raw, pack and nutrition-source columns on `ingredient`. Pure parsers in `src/shops/woolworths/` read the `window.__INITIAL_STATE__` JSON that Woolworths' public category and product pages carry, behind a polite client that obeys robots.txt and spaces requests. Server modules in `src/server/shop/` hold catalogue, linking, the live shopping list and the refresh, tested against PGlite with a fake client serving saved fixtures. A Vercel schedule calls a secret-checked route each morning; the Shop tab, a Prices section in Settings and an offline queue sit on top.

**Tech Stack:** As plan 3 (Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Drizzle, PGlite in tests, zod 4, Vitest, Playwright), AI SDK 7 through the AI Gateway as in `server/meal-ai.ts`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-16-lifeos-shop-prices-design.md` (approved 2026-12-16). Parent: `docs/superpowers/specs/2026-12-14-lifeos-design.md`. Plan 3 spec for the Week tab patterns. Read the plan 4 spec in full before starting. Next.js here differs from older versions: read the relevant guide in `apps/web/node_modules/next/dist/docs/` before writing route handlers or server actions (see `apps/web/AGENTS.md`).

## Global Constraints

- Everything in plans 1 to 3's Global Constraints still holds: strict TypeScript; South African English; no em dashes, en dashes or Unicode minus signs anywhere (code, copy, comments, commit messages); kcal stored, shown in the owner's unit via `EnergyText`/`formatEnergy`; 360 px phone; validation rejects rather than clamps owner input; every server function takes `(db, userId, ...)`, filters by `userId`, and throws `ValidationError` or `NotFoundError`; Strava data never in an AI call.
- One shop: `woolworths`. The `shop` enum, product table and client interface stay shop-neutral so another shop is one adapter later.
- **Woolworths requests.** Only these URLs are ever requested: `https://www.woolworths.co.za/robots.txt`, `https://content.woolworthsstatic.co.za/sitemap/food.xml`, `https://www.woolworths.co.za/browse/food-south-africa/<path>` and `https://www.woolworths.co.za/prod/<path>`, always without a query string. Each is checked against the robots.txt rules for `User-agent: *` before it is sent and skipped if disallowed. One request at a time per client, with a random gap of 3,000 to 6,000 ms between requests. Header `User-Agent: LifeOS/1.0 (personal price check)`; no cookies; no browser.
- **Blocks.** Status 403, 429 or 503, or a `www.woolworths.co.za` page without `window.__INITIAL_STATE__`, throws `ShopBlockedError`. A refresh run stops at the first one. Nothing retries, disguises or works around a block.
- **Prices.** Woolworths field `p10` is the price (constant `WOOLWORTHS_PRICE_FIELD = 'p10'`), `p10_kg` the per-kg price of a product sold by weight, `p10_wp` the was-price (on special when above 0). Prices are stored as integer cents.
- **Ages.** Category results cached 24 hours. A refresh reprices products last checked more than 20 hours ago. Prices older than 3 days (source `shop`) or 14 days (source `typed`) show "check price". Nutrition re-read at most every 30 days.
- **Aisles**, in this order, from the first path segment after `food-south-africa/`: `fruit-vegetables-salads` Fruit and veg, `meat-poultry-fish` Meat, poultry and fish, `milk-dairy-eggs` Dairy and eggs, `bakery` Bakery, `pantry` Pantry, `frozen-food` Frozen, `ready-meals` Ready meals, `deli-entertaining` Deli, `beverages-juices` Drinks, `chocolates-sweets-snacks` Snacks and sweets; anything else, or no product, is Other. Only categories under these ten segments are candidates for linking.
- **Fakes.** `LIFEOS_FAKE_SHOP=1` makes `getShopServices` return a fake client serving the fixtures and a fake shop AI; it throws if `VERCEL_ENV` is `production`. Playwright sets it. Unit tests inject fakes directly. Tests never touch the live site.
- **Schedule.** `apps/web/vercel.json` declares two static schedules, `shop-prices-morning` (`0 6 * * *`) and `shop-prices-follow-on` (`30 6 * * *`), both `timezone` `Africa/Johannesburg`, `path` `/api/shop/refresh`, `requestMethod` `POST`. The route checks `Authorization: Bearer <CRON_SECRET>` with a constant-time compare and answers 401 otherwise, including when `CRON_SECRET` is unset. A `path` target is used because the function-target output path for a Next.js App Router route was not verified for this project; revisit with the `vercel-schedules` skill later. `maxDuration` 300; a run stops starting new requests after 240 s.
- Limits and exact copy used in tests:
  - Typed price R0.01 to R10,000 with at most two decimals: `Enter a price from R0.01 to R10,000.`
  - Raw grams per 100 g cooked 10 to 300, whole or one decimal: `Enter grams from 10 to 300.`
  - Grams per item 1 to 2,000: `Enter grams from 1 to 2,000.`
  - Pack size 1 to 100,000 (g, ml or items): `Enter a pack size from 1 to 100,000.`
  - Product link: `Paste a link to a Woolworths product page.`
  - `Plan meals on the Week tab first.`
  - `Prices last updated <formatLogDay>.`
  - `Woolworths isn't answering right now. You can type prices instead.`
  - `Not on the list`, `Pick a product`, `Set raw weight`, `Set grams per item`, `Set pack size`, `check price`, `not seen since <formatLogDay>`, `waiting to sync`
  - `<n> lines not priced` (`1 line not priced`); `Total <R amount>` formatted `R1,410.00`.

## Review Focus

1. **Woolworths changes or blocks mid-refresh.** Expected: the run stops, Settings shows the block or error with its time, every earlier price and date stays, and the list still renders. Pinned in Task 7 (`a block stops the run and keeps prices`, `a page without state counts as a block`).
2. **Two overlapping refresh runs** (the 06:00 run's 15-minute jitter runs into the 06:30 run). Expected: no product priced twice, no duplicate history rows, no crash. Pinned in Task 7 (`overlapping runs price each product once`).
3. **A linked product whose name has no size, or a count pack against a recipe in grams.** Expected: the line shows `Set pack size` or `Set grams per item`, is counted in "not priced", and nothing throws. Pinned in Task 6 (`unsized and uncounted products are not priced`).
4. **A queued offline action whose target vanished** (a meal removed or a week re-planned on another device before the phone reconnects). Expected: the queue drops that action, clears its `waiting to sync` mark, and carries on with the rest. Pinned in Task 9 (`replays in order and drops vanished targets`).
5. **Plan changes after ticking.** Expected: ticks and "already have" stay for ingredients still on the list, and a removed ingredient's mark does nothing. Pinned in Task 6 (`marks survive plan changes`).

---

## File Structure

```
apps/web/
  drizzle/0003_*.sql                        generated
  vercel.json                               schedules (new file)
  src/db/schema.ts(.test)                   shop enum, product, price_history, ingredient_product, shop_mark,
                                            price_run, shop_category; ingredient columns; nutrition_source 'product'
  src/shops/woolworths/fixtures/*.json      copied from docs/superpowers/specs/fixtures/2026-12-16-shop-samples
  src/shops/woolworths/parse.ts(.test)      state extraction, category and product parsing, pack sizes, sitemap, aisles
  src/shops/robots.ts(.test)                robots.txt rules for User-agent *
  src/shops/woolworths/client.ts(.test)     polite fetcher, blocks
  src/shops/woolworths/client-fake.ts       fixture-backed client
  src/server/shop/shop-ai.ts(.test)         category pick and raw yield, gateway and fake
  src/server/shop/services.ts               getShopServices(env)
  src/domain/shopping.ts(.test)             quantities, cooked conversion, packs, money and quantity formatting
  src/server/shop/catalogue.ts(.test)       upsert, candidates, link, unlink, from link, nutrition, typed price, pack size
  src/server/shop/list.ts(.test)            loadShoppingList, marks, raw link, bought as is, grams per item
  src/server/shop/refresh.ts(.test)         refreshPrices, latest run summary
  src/app/api/shop/refresh/route.ts         scheduled entry point
  src/auth/public-paths.ts(.test)           + /api/shop/refresh
  src/app/(app)/shop/page.tsx               Shop tab
  src/app/(app)/shop/actions.ts
  src/components/shop/shop-line.tsx         line, marks, price edit, set-up prompts
  src/components/shop/product-picker.tsx    candidates, paste link, link and unlink
  src/components/bottom-tabs.tsx, icons.tsx + Shop tab, BagIcon
  src/app/(app)/settings/prices.tsx         Prices section and Refresh now
  src/app/(app)/form-fields.ts              revalidateScreens adds /shop
  src/components/offline-queue.ts(.test)    queue storage and replay
  src/components/planned-meals.tsx, week/plan-slot.tsx   Confirm and Skip queue offline
  public/sw.js                              /shop readable offline, cache lifeos-v4
  scripts/e2e-prepare.ts                    seed a planned meal with oats for the Shop e2e
  playwright.config.ts, playwright.pwa.config.ts   LIFEOS_FAKE_SHOP=1
  e2e/shop.spec.ts, e2e/pwa.spec.ts         new and extended
```

---

### Task 1: Schema and migration

**Files:**
- Modify: `apps/web/src/db/schema.ts`
- Create: `apps/web/drizzle/0003_*.sql` (generated with `pnpm --filter web db:generate`)
- Test: `apps/web/src/db/schema.test.ts`

**Interfaces:**
- Produces (Drizzle names; columns snake_case in SQL):
  - `shopEnum = pgEnum('shop', ['woolworths'])`; `type Shop`.
  - `priceSourceEnum = pgEnum('price_source', ['shop', 'typed'])`; `packUnitEnum = pgEnum('pack_unit', ['g', 'ml', 'each'])`; `priceRunKindEnum = pgEnum('price_run_kind', ['daily', 'manual'])`; `priceRunOutcomeEnum = pgEnum('price_run_outcome', ['running', 'ok', 'blocked', 'error'])`.
  - `nutritionSourceEnum` gains `'product'` (append; existing values unchanged).
  - `product`: `id` uuid, `shop`, `shopProductId` text, `name`, `brand` (nullable), `packAmount` double (nullable), `packUnit` (nullable), `soldByWeight` boolean default false, `priceCents` integer (nullable), `perKgCents` integer (nullable), `wasPriceCents` integer (nullable), `onSpecial` boolean default false, `priceSource` (nullable), `checkedAt` timestamptz (nullable), `notSeenSince` timestamptz (nullable), `categoryPath` text (nullable), `pagePath` text, `imageUrl` (nullable), nutrition per 100 g `kcal`, `proteinG`, `carbsG`, `fatG` (all nullable), `nutritionCheckedAt` (nullable), timestamps. Unique `(shop, shopProductId)`. No `userId` (shared catalogue).
  - `priceHistory`: `id`, `productId` (cascade), `priceCents`, `wasPriceCents` (nullable), `onSpecial`, `source`, `checkedAt`. Index on `(productId, checkedAt)`.
  - `ingredientProduct`: `userId`, `ingredientId` (cascade), `productId` (cascade), `preferred` boolean, `createdAt`. Primary key `(ingredientId, productId)`.
  - `shopMark`: `userId`, `weekStart` date, `ingredientId` (cascade), `ticked` boolean, `alreadyHave` boolean, `updatedAt`. Primary key `(userId, weekStart, ingredientId)`.
  - `priceRun`: `id`, `shop`, `kind`, `startedAt`, `finishedAt` (nullable), `priced` integer, `notFound` integer, `outcome`, `message` (nullable).
  - `shopCategory`: `shop`, `path` text, `checkedAt` (nullable), `results` jsonb (nullable; the parsed products), primary key `(shop, path)`.
  - `ingredient` gains nullable `nutritionProductId` uuid (references product, set null), `rawIngredientId` uuid (references ingredient, set null), `rawGramsPer100Cooked` double, `gramsPerItem` double, and `boughtAsIs` boolean default false.
  - All new tables added to the exported `schema` object.

- [ ] **Step 1: Write the failing tests** in `schema.test.ts` (PGlite, migrations applied): `product is unique per shop product id` (a second insert of the same `(shop, shopProductId)` throws); `deleting a product removes its links and history`; `deleting an ingredient clears links and marks`; `deleting a product clears ingredient.nutrition_product_id`; `nutrition_source accepts product`.
- [ ] **Step 2: Run** `pnpm --filter web test src/db/schema.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, then `pnpm --filter web db:generate`. Check the SQL only creates or adds (no drops or renames) and that the enum change is `ALTER TYPE ... ADD VALUE`.
- [ ] **Step 4: Run** `pnpm --filter web test` and `pnpm --filter web exec tsc --noEmit`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(db): products, links, marks and price runs`.

---

### Task 2: Woolworths parsing and robots rules

**Files:**
- Create: `apps/web/src/shops/woolworths/fixtures/` (copy every `.json` and `woolworths-robots.txt` from `docs/superpowers/specs/fixtures/2026-12-16-shop-samples/`), `apps/web/src/shops/woolworths/parse.ts`, `apps/web/src/shops/robots.ts`
- Test: `apps/web/src/shops/woolworths/parse.test.ts`, `apps/web/src/shops/robots.test.ts`

**Interfaces:**
- Produces:
  - `robots.ts`: `type RobotsRules`; `parseRobots(text: string): RobotsRules` (the `User-agent: *` group only; `Disallow` patterns with `*` wildcards and `$` anchors); `isAllowed(rules: RobotsRules, pathAndQuery: string): boolean`.
  - `parse.ts`:
    - `WOOLWORTHS_PRICE_FIELD = 'p10'`
    - `type PackSize = { amount: number; unit: 'g' | 'ml' | 'each'; soldByWeight: boolean }`
    - `type ParsedProduct = { shopProductId: string; name: string; brand: string | null; pack: PackSize | null; priceCents: number | null; perKgCents: number | null; wasPriceCents: number | null; onSpecial: boolean; pagePath: string; imageUrl: string | null }`
    - `extractInitialState(html: string): unknown | null` (the JSON after `window.__INITIAL_STATE__ =`, null when absent or unparsable)
    - `parseCategoryState(state: unknown): { products: ParsedProduct[]; total: number }` (from `plpReducer.data.response`; `pagePath` is `/` plus the result's `url`)
    - `parseProductState(state: unknown): { shopProductId: string; name: string; per100g: Per100g | null }` (from `pdp.productInfo`: `productId`, `displayName`, `multiAttributes` rows of `type` `NUTRITIONAL`; Energy in kJ converted with `kcal = kJ / 4.184`; null unless Energy, Protein, Carbohydrate and Fat are all present; `element1` values like `<3` count as 3 and `<1` as 1)
    - `parsePackSize(name: string): PackSize | null`
    - `parseFoodSitemap(xml: string): string[]` (category paths under `/browse/food-south-africa/` whose first segment is one of the ten aisles)
    - `aisleOf(categoryPath: string | null): string` and `AISLES: readonly string[]` (display names in the Global Constraints order, then `Other`)

- [ ] **Step 1: Write the failing tests:**
  - `robots.test.ts` against `fixtures/woolworths-robots.txt`: `/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats` allowed; the same path with `?page=2` and with `?sort_by=price` disallowed; `/checkout` disallowed; `/prod/Food/X/_/A-1` allowed; rules from a `Googlebot` group are ignored.
  - `parse.test.ts`:
    - `extracts the state` from `<script>window.__INITIAL_STATE__ = {"a":1};</script>`; returns null for a page without it.
    - `parses the oats category`: `woolworths-category-state.json` gives `total` 36 and 8 products; Rolled Oats 1 kg has `shopProductId` `6009101343263`, `priceCents` 4799, `onSpecial` false, `pack` `{ amount: 1000, unit: 'g', soldByWeight: false }`, `pagePath` starting `/prod/Food/Pantry/`.
    - `parses products sold by weight`: Skinless Chicken Breast Fillets Avg 900 g gives `priceCents` 12554, `perKgCents` 13499, `pack` `{ amount: 900, unit: 'g', soldByWeight: true }`; Free Range Chicken Portions Avg 3 kg gives `priceCents` 33547 (the `p10` field, not `p30`).
    - `parses count packs`: "Free Range Large Chilled Eggs 18 pk" gives 18 each; "2 x 18 pk" gives 36 each; "Free Range Liquid Egg Whites 1 L" gives 1000 ml.
    - `parsePackSize` table: "500 g" 500 g; "1.5 kg" 1500 g; "6 x 330 ml" 1980 ml; "2 L" 2000 ml; "12 pk" 12 each; "Avg 450 g" 450 g sold by weight; "Rosa Tomatoes" null.
    - `a was-price marks a special`: a copy of a fixture product with `p10_wp` 59.99 gives `wasPriceCents` 5999 and `onSpecial` true.
    - `parses the product nutrition`: `woolworths-product-state.json` gives `shopProductId` `6009101343263` and `per100g` kcal 365.9 (to one decimal), protein 12.7; a copy with the Fat row removed gives `per100g` null.
    - `aisleOf` maps `/browse/food-south-africa/milk-dairy-eggs/eggs` to `Dairy and eggs` and `/browse/food-south-africa/promotions-specials` to `Other`; `parseFoodSitemap` on a three-entry XML keeps only aisle paths.
- [ ] **Step 2: Run** `pnpm --filter web test src/shops`. Expected: FAIL.
- [ ] **Step 3: Implement.** Parse defensively with zod (`safeParse`) so a changed page gives empty results rather than a crash; a product missing `id` or `description` is skipped.
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(shops): Woolworths page parsing and robots rules`.

---

### Task 3: Woolworths client, shop AI and services

**Files:**
- Create: `apps/web/src/shops/woolworths/client.ts`, `apps/web/src/shops/woolworths/client-fake.ts`, `apps/web/src/server/shop/shop-ai.ts`, `apps/web/src/server/shop/services.ts`
- Test: `apps/web/src/shops/woolworths/client.test.ts`, `apps/web/src/server/shop/shop-ai.test.ts`

**Interfaces:**
- Consumes: Task 2 parsers and `isAllowed`; `MEAL_AI_MODEL` and the `generateText` with `Output.object` pattern from `server/meal-ai.ts`.
- Produces:
  - `client.ts`:
    - `class ShopBlockedError extends Error { constructor(public url: string, public reason: string) }`; `class ShopUnavailableError extends Error` (network failure or timeout, 15 s per request).
    - `interface ShopClient { getCategory(path: string): Promise<{ products: ParsedProduct[]; total: number }>; getProduct(pagePath: string): Promise<{ shopProductId: string; name: string; per100g: Per100g | null; product: ParsedProduct | null }>; getFoodCategories(): Promise<string[]> }` (`product` is filled when the product page state carries enough to build one; null otherwise)
    - `createWoolworthsClient(opts?: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; random?: () => number }): ShopClient`. Loads robots.txt on first use; refuses (throws `ShopBlockedError` with reason `robots`) any URL outside the Global Constraints list or disallowed by robots; serialises requests and waits `3000 + random() * 3000` ms between them.
    - `normaliseProductLink(input: string): string | null` (accepts `https://www.woolworths.co.za/prod/...` with or without query or hash, returns the path without query; anything else null).
  - `client-fake.ts`: `createFakeShopClient(opts?: { blockAfter?: number }): ShopClient` serving the fixtures: any category path containing `oats` gives the oats fixture, `eggs` the eggs fixture, `poultry` the chicken fixture, `promotions` the promotions fixture, others an empty list; `getProduct` returns the product fixture for the oats id and name-only results for others; `getFoodCategories` returns the four fixture paths. `blockAfter` throws `ShopBlockedError` after that many calls.
  - `shop-ai.ts`: `interface ShopAi { pickCategories(ingredientName: string, paths: string[]): Promise<string[]>; rawYield(cookedName: string, rawName: string): Promise<number | null> }` (up to 3 paths, each from `paths`; grams raw per 100 g cooked, 10 to 300, else null); `createGatewayShopAi(): ShopAi`; `createFakeShopAi(): ShopAi` (picks paths sharing a word with the name; `rawYield` 35 for names containing rice or pasta, else 100). AI failures return `[]` and `null` and log through `logUnexpected`.
  - `services.ts`: `type ShopServices = { client: ShopClient; ai: ShopAi }`; `getShopServices(env = process.env): ShopServices` (fakes when `LIFEOS_FAKE_SHOP === '1'`, throwing if `VERCEL_ENV === 'production'`; otherwise the real client and gateway AI).

- [ ] **Step 1: Write the failing tests:**
  - `client.test.ts` with a stub `fetch` and a recording `sleep`:
    - `reads robots first and spaces requests`: two `getCategory` calls make three fetches (robots, then two pages) and two sleeps between page requests, each 3,000 to 6,000 ms.
    - `sends the LifeOS user agent and no cookie`.
    - `never requests a disallowed or foreign URL`: `getCategory('pantry?page=2')`, a path with `?`, and `getProduct('https://evil.example/prod/x')` throw `ShopBlockedError` with reason `robots` and make no page fetch.
    - `403, 429 and 503 are blocks`; `a page without state is a block`; `a network error is unavailable`.
    - `normaliseProductLink` accepts the Rolled Oats link with `?foo=1#x` and rejects `https://www.woolworths.co.za/browse/food-south-africa/pantry` and `https://example.com/prod/x`.
  - `shop-ai.test.ts`: the gateway AI with a mock model drops paths not in the given list and caps at 3; a yield of 400 becomes null; a model error gives `[]` and `null`.
- [ ] **Step 2: Run** `pnpm --filter web test src/shops src/server/shop/shop-ai.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Send only the category names (last path segment with `-` as spaces) to the AI, de-duplicated, with the path looked up from the answer.
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(shops): polite Woolworths client and shop AI`.

---

### Task 4: Shopping maths

**Files:**
- Create: `apps/web/src/domain/shopping.ts`
- Test: `apps/web/src/domain/shopping.test.ts`

**Interfaces:**
- Produces:
  - `type PackOption = { productId: string; amount: number; priceCents: number | null; soldByWeight: boolean }` (amount in grams, ml or items, already converted to the line's unit)
  - `type PackPick = { productId: string; count: number }`
  - `bestPacks(needed: number, options: PackOption[]): { picks: PackPick[]; priceCents: number; covered: number; estimate: boolean } | null`: the cheapest multiset of priced options whose total amount is at least `needed`; ties go to fewer packs, then less overshoot; `estimate` when any pick is sold by weight; null when no option has a price and an amount.
  - `scaledGrams(lineGrams: number, eaterFactors: number[], portions: number): number` (`lineGrams * sum(factors) / portions`)
  - `rawGrams(cookedGrams: number, rawPer100Cooked: number): number`
  - `gramsPerItemFrom(lines: { quantity: number | null; unit: string | null; grams: number | null }[]): number | null`: median of `grams / quantity` over lines with quantity above 0, grams above 0 and a count unit (null, empty, `each`, `whole`, `large`, `medium`, `small`, case-insensitive).
  - `formatRand(cents: number): string` (`R1,410.00`); `formatQuantity(amount: number, unit: 'g' | 'ml' | 'each'): string` (`1.2 kg`, `850 g`, `1.5 L`, `330 ml`, `18`).

- [ ] **Step 1: Write the failing tests:** `bestPacks` picks 500 g + 1 kg (R80) for 1.2 kg from 500 g at R30 and 1 kg at R50; prefers 1 × 1 kg over 2 × 500 g at equal price; 1.6 kg of an Avg 900 g product at 12554 gives 2 packs, 25108 cents, `estimate` true; an 18-pack against 2.4 items gives one pack; options without price give null; `scaledGrams(100, [1.0, 0.5], 4)` is 37.5; `rawGrams(300, 35)` is 105; `gramsPerItemFrom` gives 50 for "2 eggs, 100 g" and "3 eggs, 150 g" with unit null, and null for a line in cups; `formatRand(141000)` is `R1,410.00`; `formatQuantity(1200, 'g')` is `1.2 kg`.
- [ ] **Step 2: Run** `pnpm --filter web test src/domain/shopping.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `bestPacks` as a dynamic programme over amount in steps of the greatest common divisor of the option amounts rounded to whole units (at least 1), up to `needed` plus the largest option.
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(domain): shopping quantities and pack choice`.

---

### Task 5: Catalogue and product linking

**Files:**
- Create: `apps/web/src/server/shop/catalogue.ts`
- Test: `apps/web/src/server/shop/catalogue.test.ts`

**Interfaces:**
- Consumes: Task 1 tables, Task 3 `ShopClient` and `ShopAi` (passed in), `parseFoodSitemap`, `aisleOf`, `ValidationError`, `NotFoundError`.
- Produces:
  - `type ProductView = { id: string; name: string; brand: string | null; pack: PackSize | null; priceCents: number | null; wasPriceCents: number | null; onSpecial: boolean; checkedAt: Date | null; priceSource: 'shop' | 'typed' | null; notSeenSince: Date | null; aisle: string; hasNutrition: boolean }`
  - `upsertProducts(db, shop: Shop, products: ParsedProduct[], categoryPath: string | null, now: Date): Promise<string[]>` (insert or update by `(shop, shopProductId)`; a changed price, was-price or special writes one `price_history` row; clears `notSeenSince`; sets `priceSource` `shop` and `checkedAt` now; returns ids in input order)
  - `findCandidates(db, userId, services, ingredientId: string, now: Date): Promise<{ products: ProductView[]; unavailable: boolean }>`: categories by word match of the ingredient name against category names (saved list in `shopCategory` rows; fetched with `getFoodCategories` when none exist), AI fallback when no word matches, at most 3; each category served from `shopCategory.results` when checked within 24 h, else fetched, upserted and cached; products ranked by shared words with the ingredient name, then price. A `ShopBlockedError` or `ShopUnavailableError` returns what the cache holds with `unavailable: true`.
  - `productFromLink(db, userId, services, link: string, now: Date): Promise<ProductView>` (`Paste a link to a Woolworths product page.` when `normaliseProductLink` gives null)
  - `linkProduct(db, userId, services, ingredientId: string, productId: string, now: Date): Promise<void>`: first link becomes preferred; reads nutrition from the product page when `nutritionCheckedAt` is null or over 30 days; applies the label rules below.
  - `unlinkProduct(db, userId, ingredientId, productId): Promise<void>` (clears `ingredient.nutritionProductId` if it pointed there; the next link becomes preferred if the preferred one was removed)
  - `setPreferredProduct(db, userId, ingredientId, productId): Promise<void>`
  - `useProductNutrition(db, userId, ingredientId, productId): Promise<void>` (the "Use pack label values" tap)
  - `linkedProducts(db, userId, ingredientIds: string[]): Promise<Map<string, (ProductView & { preferred: boolean })[]>>`
  - `typePrice(db, userId, productId, rand: number, now: Date): Promise<void>` (must be linked by this owner; `priceSource` `typed`, one history row)
  - `setProductPack(db, userId, productId, input: { amount: number; unit: 'g' | 'ml' | 'each' }): Promise<void>` (must be linked by this owner)
  - Label rules: if the ingredient's `source` is `estimate` and it has no `nutritionProductId`, the first linked product with nutrition sets kcal and macros per 100 g, `source` `product` and `nutritionProductId`; any other source changes only through `useProductNutrition`.

- [ ] **Step 1: Write the failing tests** (PGlite, fake client and fake AI):
  - `upsert writes history only on change`: the same product upserted twice at the same price makes one history row; a new price makes a second.
  - `finds oat candidates by word match and caches them`: an ingredient "rolled oats" returns Rolled Oats 1 kg first; a second call within 24 h makes no client call; one after 25 h fetches again.
  - `falls back to the AI when no word matches`.
  - `a block returns the cache marked unavailable` (fake client with `blockAfter: 0`).
  - `links, prefers and unlinks`; `the first link takes label values over an estimate` (kcal 365.9, source `product`); `a usda ingredient keeps its values until the owner taps`; `unlinking keeps values and clears the pointer`.
  - `a product from a pasted link`, and `rejects a link that is not a product page`.
  - `typed price is dated and sourced typed`, rejects 0, 10,000.01 and 1.234 with `Enter a price from R0.01 to R10,000.`; `another owner's product is not found`.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/shop/catalogue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `db.transaction` for multi-statement writes.
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): Woolworths catalogue and product linking`.

---

### Task 6: The shopping list

**Files:**
- Create: `apps/web/src/server/shop/list.ts`
- Test: `apps/web/src/server/shop/list.test.ts`

**Interfaces:**
- Consumes: Task 4 maths, Task 5 `linkedProducts`, `checkPlanWeek`, `listEaters`, Task 1 tables, `ShopAi`.
- Produces:
  - `type ListLine = { ingredientId: string; name: string; needed: number; unit: 'g' | 'ml' | 'each'; aisle: string; products: (ProductView & { preferred: boolean })[]; picks: { product: ProductView; count: number }[]; priceCents: number | null; estimate: boolean; problem: 'pick-product' | 'set-pack-size' | 'set-grams-per-item' | null; checkPrice: boolean; ticked: boolean; alreadyHave: boolean }`
  - `type NotOnList = { kind: 'no-ingredient' | 'no-grams' | 'set-raw-weight'; text: string; recipeName: string; ingredientId: string | null }`
  - `type ShoppingList = { weekStart: Day; hasMeals: boolean; groups: { aisle: string; lines: ListLine[] }[]; notOnList: NotOnList[]; totalCents: number; notPriced: number; lastRefresh: Date | null }`
  - `loadShoppingList(db, userId, weekStart: Day, now: Date): Promise<ShoppingList>`
  - `setMark(db, userId, weekStart: Day, ingredientId: string, mark: { ticked?: boolean; alreadyHave?: boolean }, now: Date): Promise<void>`
  - `setRawLink(db, userId, cookedId: string, rawId: string, rawPer100Cooked: number): Promise<void>`; `suggestRawYield(db, userId, services, cookedId: string, rawId: string): Promise<number | null>`; `setBoughtAsIs(db, userId, ingredientId, value: boolean): Promise<void>`; `setGramsPerItem(db, userId, ingredientId, grams: number): Promise<void>`; `rawCandidates(db, userId, cookedId): Promise<{ id: string; name: string }[]>` (raw-state ingredients sharing a word, best first)

Rules for `loadShoppingList`, in order:
1. Plan items in the week (`checkPlanWeek`), not skipped; each line's grams scaled by `scaledGrams` with the item's eaters' factors and the recipe's portions.
2. Recipe lines with no ingredient go to `notOnList` as `no-ingredient`, with no grams as `no-grams`.
3. Cooked ingredients: with `rawIngredientId` and `rawGramsPer100Cooked`, converted by `rawGrams` and merged into the raw ingredient; with `boughtAsIs`, kept as themselves; otherwise `notOnList` as `set-raw-weight`.
4. Lines summed per ingredient. Unit `g`, except an ingredient whose preferred product is counted in items, which converts with `gramsPerItem` (or `gramsPerItemFrom` its recipe lines) into `each`, else `set-grams-per-item`.
5. Packs from `bestPacks` over linked products, converting ml as g. No linked product gives `pick-product`; linked products all without pack size give `set-pack-size`.
6. `checkPrice` when any picked product's price is older than its limit (3 days `shop`, 14 days `typed`).
7. Groups follow `AISLES`, from the preferred product's category; lines by name within a group; "already have" lines last in their group.
8. `totalCents` sums priced lines that are not "already have"; `notPriced` counts lines without a price that are not "already have".
9. `lastRefresh` is the latest `priceRun.finishedAt` with outcome `ok`.

- [ ] **Step 1: Write the failing tests:**
  - `scales by eaters and portions` (factors 1.0 and 0.5, 4-portion recipe, 400 g line gives 150 g).
  - `sums one ingredient across meals`; `skipped meals add nothing, confirmed ones do`.
  - `converts cooked rice to raw` (300 g cooked at 35 gives 105 g on the raw line) and `a cooked line without raw weight is not on the list`; `bought as is keeps the cooked ingredient`.
  - `lines without ingredient or grams are not on the list`.
  - `prices the cheapest packs and totals` (oats 1.2 kg with 500 g at R30 and 1 kg at R50 linked: R80.00).
  - `unsized and uncounted products are not priced` (a product with null pack gives `set-pack-size`; an egg pack with no grams per item gives `set-grams-per-item`; both count in `notPriced`; no throw).
  - `eggs use grams per item from the recipe` (2 eggs, 100 g, an 18 pk: one pack).
  - `already have leaves the total; ticked stays`.
  - `marks survive plan changes` (tick oats, remove one oats meal, tick remains; remove all, no line and no error).
  - `old prices ask to be checked` (shop price 4 days old, typed price 15 days old).
  - `an empty week says it has no meals`; `a week outside the window is refused`.
  - `suggestRawYield uses the AI and rejects out-of-range answers`; `setRawLink` rejects 9 and 301 with `Enter grams from 10 to 300.`; `setGramsPerItem` rejects 0 and 2,001.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/shop/list.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): the week's shopping list`.

---

### Task 7: Daily refresh, schedule and Settings

**Files:**
- Create: `apps/web/src/server/shop/refresh.ts`, `apps/web/src/app/api/shop/refresh/route.ts`, `apps/web/vercel.json`, `apps/web/src/app/(app)/settings/prices.tsx`
- Modify: `apps/web/src/auth/public-paths.ts` (and its test), `apps/web/src/app/(app)/settings/page.tsx`, `apps/web/src/app/(app)/settings/actions.ts` (Refresh now)
- Test: `apps/web/src/server/shop/refresh.test.ts`, `apps/web/src/auth/public-paths.test.ts`

**Interfaces:**
- Consumes: Task 5 `upsertProducts`, Task 3 client, Task 1 tables.
- Produces:
  - `refreshPrices(db, client: ShopClient, opts: { now: () => Date; budgetMs: number; kind: 'daily' | 'manual' }): Promise<{ runId: string; outcome: 'ok' | 'blocked' | 'error' | 'skipped'; priced: number; notFound: number }>`:
    1. If a run is `running` and started under 10 minutes ago, return `skipped` without writing (guards overlapping runs).
    2. Insert a `running` row.
    3. Products linked by any owner whose `checkedAt` is null or more than 20 hours old, oldest first, grouped by `categoryPath`; fetch each category once, upsert what it returns; linked products not seen there are fetched from their product page; products found nowhere get `notSeenSince` (kept if already set) and count in `notFound`.
    4. Once a week (no `shopCategory` row checked in 7 days), refresh the category list with `getFoodCategories`.
    5. Stop starting requests after `budgetMs`; the next run continues (step 3 skips what was priced).
    6. Finish the row with outcome and counts; `ShopBlockedError` gives `blocked` with the reason and URL in `message`; any other error gives `error` with `describeError`.
  - `latestRuns(db): Promise<{ lastOk: Date | null; last: { kind; outcome; finishedAt; priced; notFound; message } | null }>`
  - Route `POST /api/shop/refresh`: `export const maxDuration = 300`; checks the bearer secret as in Global Constraints; calls `refreshPrices` with `budgetMs: 240_000`, `kind: 'daily'`; answers 200 with the counts as JSON. `/api/shop/refresh` added to the public paths (the route checks its own secret).
  - `vercel.json`: `{ "$schema": "https://openapi.vercel.sh/vercel.json", "schedules": { ... } }` exactly as in Global Constraints. No `crons`.
  - Settings **Prices** section: "Woolworths prices last updated <formatLogDay> at <HH:MM>" or "Not updated yet"; the last run's counts; a blocked or error line in the warning colour with its time and message; a **Refresh now** button (server action, owner only, `budgetMs: 50_000`, `kind: 'manual'`, disabled while pending and offline).

- [ ] **Step 1: Write the failing tests:**
  - `refresh.test.ts` (fake client): `prices linked products once per category`; `skips products checked in the last 20 hours`; `marks products it cannot find`; `a block stops the run and keeps prices` (blockAfter 1: outcome `blocked`, earlier prices and `checkedAt` unchanged for the rest); `a page without state counts as a block` (stub client throwing `ShopBlockedError` with reason `no state`); `stops at the time budget` (a fake clock advancing 100 s per request with budget 240 s); `overlapping runs price each product once` (two `refreshPrices` calls with `Promise.all`: one is `skipped`, history rows equal products priced); `refreshes the category list weekly`.
  - `public-paths.test.ts`: `/api/shop/refresh` is public; `/api/shop/other` is not.
  - A route test calling the exported `POST` with no header, a wrong secret and with `CRON_SECRET` unset: all 401; the right secret calls the refresh (fake services).
- [ ] **Step 2: Run** `pnpm --filter web test src/server/shop/refresh.test.ts src/auth src/app/api`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `crypto.timingSafeEqual` on equal-length buffers.
- [ ] **Step 4: Run** `pnpm --filter web test` and `pnpm --filter web lint`. Expected: all PASS, clean.
- [ ] **Step 5: Commit** `feat: daily Woolworths price refresh and Prices in Settings`.

---

### Task 8: Shop tab

**Files:**
- Create: `apps/web/src/app/(app)/shop/page.tsx`, `apps/web/src/app/(app)/shop/actions.ts`, `apps/web/src/components/shop/shop-line.tsx`, `apps/web/src/components/shop/product-picker.tsx`, `apps/web/e2e/shop.spec.ts`
- Modify: `apps/web/src/components/bottom-tabs.tsx`, `apps/web/src/components/icons.tsx` (`BagIcon`), `apps/web/src/app/(app)/form-fields.ts` (`revalidateScreens` adds `/shop`), `apps/web/scripts/e2e-prepare.ts`, `apps/web/playwright.config.ts` and `apps/web/playwright.pwa.config.ts` (`LIFEOS_FAKE_SHOP: '1'`)

**Interfaces:**
- Consumes: Task 6 `loadShoppingList` and setters, Task 5 linking functions, `getShopServices`, `useOnline`, the Week tab's week controls and `?week=` parameter, `ui.ts` classes, the in-place panel pattern of `components/week/plan-slot.tsx`.
- Produces: `/shop?week=<Monday>`; tabs **Today, Week, Shop, Meals, Progress**; server actions `setMarkAction`, `findCandidatesAction`, `productFromLinkAction`, `linkProductAction`, `unlinkProductAction`, `setPreferredAction`, `useProductNutritionAction`, `typePriceAction`, `setProductPackAction`, `setRawLinkAction`, `suggestRawYieldAction`, `setBoughtAsIsAction`, `setGramsPerItemAction`, all owner-checked and revalidating through `revalidateScreens`.

Screen, per spec 7.1 and its sketch: header with the week range, "Woolworths prices <HH:MM> today" or `Prices last updated <date>.` (warning colour after 3 days); groups by aisle; each line shows name and needed quantity, picks ("2 × Rolled Oats 1 kg"), price, `about` for estimates, `special` with the was-price, `check price` and the date when old, `not seen since <date>`, a **bought** checkbox and an **already have** toggle (44 px targets); a line's problem shows as a button (`Pick a product`, `Set pack size`, `Set grams per item`) opening its panel; tapping a price opens a typed-price field; `Not on the list (<n>)` lists those entries with `Set raw weight` panels (raw ingredient choices from `rawCandidates`, yield pre-filled from `suggestRawYieldAction`, and a "Bought as is" option); the footer shows `Total R…` and `<n> lines not priced`. An empty week shows `Plan meals on the Week tab first.` linking to `/week?week=<Monday>`. The picker lists candidates with name, pack, price and date, a "Paste a Woolworths link" field, the linked products with Preferred and Unlink, "Use pack label values" where offered, and `Woolworths isn't answering right now. You can type prices instead.` when unavailable. Every write control is disabled offline with `You're offline. This needs a connection.` except bought and already have (Task 9 queues those).

- [ ] **Step 1: Seed and write the failing e2e** `shop.spec.ts` (360 × 780, fake shop): the existing `E2E_SEED_MEAL=1` seed in `e2e-prepare.ts` also creates a recipe "Overnight oats" (2 portions, a line "240 g rolled oats" linked to an ingredient "rolled oats") planned for this week's Monday breakfast for the owner. Tests: `shows the week's oats and picks a product` (line shows 120 g and `Pick a product`; the picker lists Rolled Oats 1 kg at R47.99; linking it shows `1 × Rolled Oats 1 kg` and `Total R47.99`); `ticks and already have` (already have moves the line last and the total to R0.00, with no "not priced" note); `types a price` (R45.50 shows and the total follows); `empty week links to the Week tab` (next week); `the Shop tab sits between Week and Meals`; every control at least 44 × 44.
- [ ] **Step 2: Run** `pnpm --filter web e2e e2e/shop.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the page, actions and components.
- [ ] **Step 4: Run** `pnpm --filter web test`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit` and `pnpm --filter web e2e`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(ui): Shop tab with Woolworths prices`.

---

### Task 9: Offline queue and the Shop tab offline

**Files:**
- Create: `apps/web/src/components/offline-queue.ts`
- Modify: `apps/web/src/components/shop/shop-line.tsx`, `apps/web/src/components/planned-meals.tsx`, `apps/web/src/components/week/plan-slot.tsx`, `apps/web/public/sw.js`, `apps/web/e2e/pwa.spec.ts`
- Test: `apps/web/src/components/offline-queue.test.ts`

**Interfaces:**
- Consumes: `setMarkAction`, `confirmPlanItemAction`, `skipPlanItemAction`, `useOnline`.
- Produces:
  - `type QueuedAction = { id: string; kind: 'mark'; weekStart: Day; ingredientId: string; mark: { ticked?: boolean; alreadyHave?: boolean } } | { id: string; kind: 'confirm' | 'skip'; planItemId: string }`
  - `createOfflineQueue(storage: Pick<Storage, 'getItem' | 'setItem'>, key = 'lifeos-offline-queue')` returning `{ add(action: Omit<QueuedAction, 'id'>): QueuedAction; list(): QueuedAction[]; replay(run: (a: QueuedAction) => Promise<'ok' | 'gone' | 'retry'>): Promise<void>; subscribe(fn: () => void): () => void }`. `add` replaces an earlier queued `mark` for the same week and ingredient (last write wins). `replay` runs in order; `ok` and `gone` remove the action; `retry` stops and keeps it and the rest.
  - `useOfflineQueue()` hook: replays on mount and on the `online` event; exposes `pending(ingredientIdOrPlanItemId): boolean` for the `waiting to sync` mark. A `NotFoundError` or `ValidationError` from an action counts as `gone`; a network failure as `retry`.
  - `sw.js`: `READABLE_PAGES` adds `/shop`, the `/week` same-week fallback applies to `/shop`, `CACHE` becomes `lifeos-v4`.
- Bought and already have on the Shop tab, and Confirm and Skip on Today and the Week tab, go to the queue when offline and show `waiting to sync`; everything else keeps the offline note.

- [ ] **Step 1: Write the failing tests:**
  - `offline-queue.test.ts` with an in-memory storage: `keeps order across reloads`; `a later mark replaces an earlier one for the same line`; `replays in order and drops vanished targets` (actions A ok, B gone, C ok: all removed, run order A, B, C); `a retry stops the replay and keeps the rest`.
  - `pwa.spec.ts` additions (production build, service worker): `the Shop tab reads offline` (visit `/shop`, go offline, reload: the oats line shows); `a tick made offline syncs` (offline tick shows `waiting to sync`; back online the mark clears and a reload shows it ticked); `a confirm made offline syncs` (Today's seeded breakfast, when its time has passed, confirmed offline, logged after reconnecting; use the e2e clock helpers already in `pwa.spec.ts` or skip this case with a comment when the seeded slot has not started).
- [ ] **Step 2: Run** `pnpm --filter web test src/components/offline-queue.test.ts` and `pnpm --filter web e2e:pwa`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test`, `pnpm --filter web lint`, `pnpm --filter web e2e` and `pnpm --filter web e2e:pwa`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: offline ticks, confirms and skips`.

---

### Task 10: Live check (owner checkpoint)

Done by the controller with the owner after merge and push, never by a subagent.

- [ ] Before pushing: the owner adds `CRON_SECRET` (a random string of at least 32 characters) to the Vercel project for Production. The controller never sees or prints it.
- [ ] After the Vercel build: the build log shows `Migrations applied (postgres).`; `/sign-in` returns 200; `vercel schedules list` (from a linked scratch folder) shows both schedules active in production.
- [ ] **Woolworths from Vercel:** the owner taps Settings, Prices, Refresh now with one product linked. Expected: outcome ok and a price. If blocked, report it; the Shop tab then runs on typed prices and the owner decides what next (spec 11.1).
- [ ] **Price field:** the owner compares one product's LifeOS price with the Woolworths app at their delivery address. If they differ and `p30` or `p60` matches, change `WOOLWORTHS_PRICE_FIELD` in a follow-up.
- [ ] The next morning, Settings shows a 06:00 run (within the 15-minute jitter) with outcome ok.
- [ ] Owner walk-through on the phone: plan the week, link four ingredients, tick a line offline in a shop and see it sync.
