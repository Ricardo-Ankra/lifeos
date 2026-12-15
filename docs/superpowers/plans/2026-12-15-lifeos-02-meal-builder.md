# LifeOS Plan 2: Meal Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner types a recipe in plain words and gets a saved meal with kcal and macros per portion in about a minute, then logs a portion of it, or one typed line of food, from Today.

**Architecture:** Pure nutrition maths in `src/domain/nutrition.ts`. Two outside services sit behind interfaces with in-repo fakes: `MealAi` (AI SDK 7, `generateText` with `Output.object`, through the Vercel AI Gateway) and `UsdaClient` (USDA FoodData Central). `src/server/work-out.ts` runs approach A: one AI parse call, saved ingredients first, USDA search for new generic foods, one AI resolve call that picks a USDA candidate or estimates. Ingredients, recipes and logging are server modules tested against PGlite like plan 1. The Meals tab and Today's food panel call them through server actions.

**Tech Stack:** As plan 1 (Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Drizzle, PGlite in tests, zod 4, Vitest, Playwright), plus `ai@^7.1.5`.

**Spec:** `docs/superpowers/specs/2026-12-14-lifeos-meal-builder-design.md` (approved 2026-12-15). Parent: `docs/superpowers/specs/2026-12-14-lifeos-design.md`. Read the meal builder spec in full before starting. The code base is `main` after the Balance redesign merge (400b912): use the class names in `src/components/ui.ts` and the patterns in `src/components/quick-add.tsx` and `src/components/entry-forms.tsx`.

## Global Constraints

- Everything in plan 1's Global Constraints still holds (strict TypeScript, South African English, no em dashes, en dashes or Unicode minus signs anywhere, kcal stored, 360 px phone, zod validation that rejects rather than clamps owner input).
- AI model: `anthropic/claude-haiku-5.5` through the AI Gateway, as the exported constant `MEAL_AI_MODEL`. The AI receives only the typed text and saved ingredient names, never Strava data or any other owner data.
- Unit and e2e tests never call the real AI or USDA. Vitest uses fakes or `MockLanguageModelV4` from `ai/test`; Playwright sets `LIFEOS_FAKE_AI=1`.
- Env vars: `AI_GATEWAY_API_KEY` (local only; Vercel deployments authenticate to the Gateway by OIDC), `USDA_API_KEY`, `LIFEOS_FAKE_AI`. Never commit values.
- USDA data types `Foundation` and `SR Legacy` only. Branded is never requested.
- Limits: ingredient text 1 to 2,000 characters; at most 40 lines; grams per line above 0 and at most 5,000; per 100 g: kcal above 0 and at most 900, each macro 0 to 100 g, macros together at most 100 g; recipe name 1 to 100 characters; recipe portions a whole number 1 to 50; notes at most 1,000 characters; logged portions 0.5 to 10 in steps of 0.5.
- Source badges read exactly `USDA`, `estimate`, `label`, and `needs fixing`.
- The AI-unavailable message is exactly: "Couldn't work that out right now. Your text is kept, so try again in a moment."
- Log entries copy their numbers at logging time. Nothing in this plan recalculates an existing `food_log` row.

## Review Focus

1. **The AI returns nonsense numbers** (grams 0, negative or 50,000; an estimate of 2,000 kcal per 100 g; a `savedId` that is not in the list it was given). Expected: that line shows "needs fixing" or is treated as new; nothing out of range is saved. Pinned in Task 5 (`rejects out-of-range AI numbers`, `ignores an unknown savedId`).
2. **The same new food twice in one text** ("2 eggs, 1 egg yolk, 1 egg" or a repeated line). Expected: one ingredient row, both lines point at it, no unique-key crash. Pinned in Task 5 (`one ingredient for a repeated new food`).
3. **Reparse after a fix.** The owner fixes grams on one line and rematches another, then edits the text elsewhere and works it out again. Expected: both fixes survive on the unchanged lines. Pinned in Task 6 (`reparse keeps fixes on unchanged lines`).
4. **A kJ owner typing label values.** The pack says 1,046 kJ per 100 g. Expected: stored as 250 kcal per 100 g, logged entries show kJ. Pinned in Task 5 (`label values in kJ`) and Task 7 (`logs in kcal, shows in the owner's unit`).
5. **Deleting a recipe that was logged.** Expected: the log entry keeps its name and numbers, its recipe link becomes null, and the day's total does not change. Pinned in Task 7 (`deleting the recipe keeps the entry`).

---

## File Structure

```
apps/web/
  .env.example                         + AI_GATEWAY_API_KEY, USDA_API_KEY, LIFEOS_FAKE_AI
  playwright.config.ts                 + LIFEOS_FAKE_AI: '1' in webServer.env
  drizzle/0001_*.sql                   generated
  src/domain/nutrition.ts(.test)       Per100g maths, name normalising
  src/db/schema.ts(.test)              ingredient, recipe, recipe_line; food_log.recipe_id; 'recipe' source
  src/server/usda.ts(.test)            UsdaClient, per-100 g extraction
  src/server/usda-fake.ts              fixed food table for dev and tests
  src/server/meal-ai.ts(.test)         MealAi interface, schemas, Gateway implementation
  src/server/meal-ai-fake.ts           rule-based fake parser and resolver
  src/server/meal-services.ts(.test)   picks real or fake services from env
  src/server/ingredients.ts(.test)     saved ingredients, search, match and label fixes
  src/server/work-out.ts(.test)        approach A pipeline
  src/server/recipes.ts(.test)         save, reparse, line fixes, list, duplicate, delete
  src/server/food-log.ts(.test)        + logRecipe, logTyped, estimateNote
  src/app/(app)/meals/page.tsx         list
  src/app/(app)/meals/new/page.tsx     new recipe form
  src/app/(app)/meals/[id]/page.tsx    recipe view and fixing
  src/app/(app)/meals/actions.ts       server actions for meals and line fixes
  src/app/(app)/today/actions.ts       + typed food and saved meal actions
  src/app/(app)/form-fields.ts         revalidateScreens adds /meals
  src/components/meals/recipe-form.tsx
  src/components/meals/line-list.tsx   LineRow, LineFixPanel (shared by recipes and typed food)
  src/components/meals/nutrition-summary.tsx
  src/components/food-panel.tsx        Today "Add food" contents: typed, saved meal, manual
  src/components/quick-add.tsx         food sheet renders FoodPanel
  src/components/bottom-tabs.tsx       + Meals tab
  src/components/icons.tsx             + BowlIcon
  src/components/entry-forms.tsx       FoodRow shows the estimate mark and note
  e2e/meals.spec.ts                    new
  e2e/today.spec.ts                    updated for the new food panel
```

---

### Task 1: Nutrition maths

**Files:**
- Create: `apps/web/src/domain/nutrition.ts`
- Test: `apps/web/src/domain/nutrition.test.ts`

**Interfaces:**
- Produces:
  - `type Per100g = { kcal: number; proteinG: number; carbsG: number; fatG: number }`
  - `type Nutrition = Per100g` (absolute amounts)
  - `const ZERO: Nutrition`
  - `forGrams(per100: Per100g, grams: number): Nutrition`
  - `addUp(items: Nutrition[]): Nutrition`
  - `divide(n: Nutrition, by: number): Nutrition`
  - `times(n: Nutrition, by: number): Nutrition`
  - `normaliseName(name: string): string`
  - `per100gProblem(p: Per100g): string | null` (null when within the Global Constraints limits, else a plain message)

- [ ] **Step 1: Write the failing tests**

```ts
it('scales per 100 g to grams', () => {
  expect(forGrams({ kcal: 106, proteinG: 22.5, carbsG: 0, fatG: 1.93 }, 200))
    .toEqual({ kcal: 212, proteinG: 45, carbsG: 0, fatG: 3.86 });
});
it('adds up and divides into portions', () => {
  const total = addUp([{ kcal: 212, proteinG: 45, carbsG: 0, fatG: 4 }, { kcal: 365, proteinG: 7, carbsG: 80, fatG: 1 }]);
  expect(total).toEqual({ kcal: 577, proteinG: 52, carbsG: 80, fatG: 5 });
  expect(divide(total, 2).kcal).toBe(288.5);
  expect(addUp([])).toEqual(ZERO);
});
it('normalises names', () => {
  expect(normaliseName('  Chicken   Breast. ')).toBe('chicken breast');
  expect(normaliseName('Sweet-chilli Sauce')).toBe('sweet-chilli sauce');
});
it('checks per 100 g limits', () => {
  expect(per100gProblem({ kcal: 250, proteinG: 5, carbsG: 40, fatG: 8 })).toBeNull();
  expect(per100gProblem({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 })).not.toBeNull();
  expect(per100gProblem({ kcal: 901, proteinG: 0, carbsG: 0, fatG: 100 })).not.toBeNull();
  expect(per100gProblem({ kcal: 400, proteinG: 60, carbsG: 50, fatG: 0 })).not.toBeNull();
});
```

- [ ] **Step 2: Run** `pnpm --filter web test src/domain/nutrition.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** in `src/domain/nutrition.ts`. `normaliseName` lowercases, trims, collapses whitespace and strips trailing `.,;:`. No rounding anywhere in this module; display code rounds.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(domain): nutrition maths for meals`.

---

### Task 2: Schema and migration

**Files:**
- Modify: `apps/web/src/db/schema.ts`
- Create: `apps/web/drizzle/0001_*.sql` (generated)
- Test: `apps/web/src/db/schema.test.ts`

**Interfaces:**
- Produces (Drizzle tables and enums, all exported and added to `schema`):
  - `ingredientStateEnum = pgEnum('ingredient_state', ['raw', 'cooked', 'na'])`, `type IngredientState`
  - `ingredientKindEnum = pgEnum('ingredient_kind', ['generic', 'packaged'])`, `type IngredientKind`
  - `nutritionSourceEnum = pgEnum('nutrition_source', ['usda', 'estimate', 'label'])`, `type NutritionSource`
  - `foodSourceEnum` gains `'recipe'` appended at the end.
  - `ingredient`: `id` uuid pk, `userId`, `name` text, `normName` text, `state`, `kind`, `kcal`, `proteinG`, `carbsG`, `fatG` (double, not null, per 100 g), `source`, `usdaFdcId` integer null, `createdAt`, `updatedAt`. Unique `ingredient_user_name_state_unique` on (`userId`, `normName`, `state`).
  - `recipe`: `id`, `userId`, `name`, `portions` integer, `ingredientText` text, `notes` text null, `createdAt`, `updatedAt`. Index on `userId`.
  - `recipeLine`: `id`, `recipeId` (fk recipe, cascade), `position` integer, `sourceText`, `name`, `state`, `quantity` double null, `unit` text null, `grams` double null, `ingredientId` uuid null (fk ingredient, `onDelete: 'set null'`). Index on `recipeId`.
  - `foodLog.recipeId` uuid null (fk recipe, `onDelete: 'set null'`).

- [ ] **Step 1: Write the failing tests** in `schema.test.ts`, using `createTestDb` and `addUser`:
  - `ingredient names are unique per owner and state`: inserting ("rice", raw) twice for one user throws; ("rice", cooked) and another user's ("rice", raw) succeed.
  - `deleting a recipe cascades its lines and nulls food_log.recipe_id`.
  - `food_log accepts source recipe`.
- [ ] **Step 2: Run** `pnpm --filter web test src/db/schema.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add the tables, then generate** with `pnpm --filter web db:generate`. Check the SQL adds the enum value with `ALTER TYPE "public"."food_source" ADD VALUE 'recipe'` and contains no destructive statements.
- [ ] **Step 4: Run** the schema tests, then `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(db): ingredients, recipes and recipe lines`.

---

### Task 3: USDA client and fake

**Files:**
- Create: `apps/web/src/server/usda.ts`, `apps/web/src/server/usda-fake.ts`
- Test: `apps/web/src/server/usda.test.ts`

**Interfaces:**
- Consumes: `Per100g` (Task 1).
- Produces:
  - `type UsdaCandidate = { fdcId: number; description: string; per100g: Per100g }`
  - `interface UsdaClient { search(query: string): Promise<UsdaCandidate[]>; get(fdcId: number): Promise<UsdaCandidate | null> }`
  - `class UsdaUnavailableError extends Error`
  - `per100gFromUsda(nutrients: UsdaNutrient[]): Per100g | null`, where `UsdaNutrient = { nutrientId?: number; value?: number; nutrient?: { id: number }; amount?: number }` (search results use the first pair, the single-food endpoint the second)
  - `createUsdaClient(opts: { apiKey: string; fetch?: typeof fetch; timeoutMs?: number }): UsdaClient` (default timeout 8,000 ms)
  - `createFakeUsdaClient(): UsdaClient` and `FAKE_USDA_FOODS: UsdaCandidate[]`

Energy rule for `per100gFromUsda`: nutrient 1008, else 2048, else 2047, else `4 × protein + 4 × carbs + 9 × fat` when all three are present, else null. Protein 1003, fat 1004, carbs 1005; a missing macro reads as 0 and a negative value (USDA reports carbs "by difference", which can dip below 0) reads as 0. Candidates whose result is null are dropped.

Real requests: `GET https://api.nal.usda.gov/fdc/v1/foods/search?query=…&dataType=Foundation,SR%20Legacy&pageSize=5&api_key=…` and `GET https://api.nal.usda.gov/fdc/v1/food/{fdcId}?api_key=…`. A non-2xx answer, timeout or network error throws `UsdaUnavailableError`. `get` returns null on 404.

`FAKE_USDA_FOODS` (fdcIds from 9000001 upwards), per 100 g:

| description | kcal | P | C | F |
|---|---|---|---|---|
| Chicken, breast, boneless, skinless, raw | 106 | 22.5 | 0 | 1.93 |
| Rice, basmati, white, raw | 365 | 7.13 | 80 | 0.66 |
| Rice, white, cooked | 130 | 2.69 | 28.2 | 0.28 |
| Egg, whole, raw, fresh | 143 | 12.6 | 0.72 | 9.51 |
| Avocado, raw | 160 | 2 | 8.53 | 14.7 |
| Oil, olive | 884 | 0 | 0 | 100 |
| Bread, whole-wheat | 252 | 12.3 | 42.7 | 3.5 |
| Butter, salted | 717 | 0.85 | 0.06 | 81.1 |

Fake `search` returns foods whose lowercased description contains every query word of 3 or more letters, at most 5; fake `get` looks up by fdcId.

- [ ] **Step 1: Write the failing tests:**
  - `reads Foundation energy from Atwater factors`: nutrients `[{nutrientId:1003,value:22.5},{nutrientId:1004,value:1.93},{nutrientId:1005,value:0},{nutrientId:2047,value:106},{nutrientId:2048,value:112}]` gives `{kcal:112, proteinG:22.5, carbsG:0, fatG:1.93}`.
  - `prefers 1008 and reads the single-food shape`: `[{nutrient:{id:1008},amount:172},{nutrient:{id:1003},amount:20.8}]` gives kcal 172, protein 20.8, carbs 0, fat 0.
  - `negative carbs read as 0`; `no energy and missing macros gives null`.
  - `search sends the data types and key, and maps foods` with an injected `fetch` stub; assert the URL contains `dataType=Foundation,SR%20Legacy` and `pageSize=5`.
  - `search throws UsdaUnavailableError on 500`; `get returns null on 404`.
  - `fake search matches every word`: `search('chicken breast')` returns the chicken row; `search('basmati rice')` returns only the basmati row.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/usda.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): USDA FoodData Central client with fake`.

---

### Task 4: Meal AI, fake and service selection

**Files:**
- Modify: `apps/web/package.json` (add `ai@^7.1.5` with `pnpm --filter web add ai@^7.1.5`), `apps/web/.env.example`, `apps/web/playwright.config.ts`
- Create: `apps/web/src/server/meal-ai.ts`, `apps/web/src/server/meal-ai-fake.ts`, `apps/web/src/server/meal-services.ts`
- Test: `apps/web/src/server/meal-ai.test.ts`, `apps/web/src/server/meal-services.test.ts`

Read `node_modules/ai/docs/03-ai-sdk-core/10-generating-structured-data.mdx` and `55-testing.mdx` before writing code; do not write AI SDK calls from memory.

**Interfaces:**
- Consumes: `Per100g`, `IngredientState`, `IngredientKind`, `UsdaClient`, `createUsdaClient`, `createFakeUsdaClient`.
- Produces:
  - `const MEAL_AI_MODEL = 'anthropic/claude-haiku-5.5'`
  - `type SavedRef = { id: string; name: string; state: IngredientState }`
  - `type ParsedLine = { text: string; name: string; state: IngredientState; quantity: number | null; unit: string | null; grams: number | null; kind: IngredientKind; savedId: string | null; search: string | null }`
  - `type ResolveItem = { key: number; name: string; state: IngredientState; kind: IngredientKind; candidates: { fdcId: number; description: string }[] }`
  - `type Resolution = { key: number; fdcId: number | null; estimate: Per100g | null }`
  - `interface MealAi { parse(text: string, saved: SavedRef[]): Promise<ParsedLine[]>; resolve(items: ResolveItem[]): Promise<Resolution[]> }`
  - `class MealAiUnavailableError extends Error`
  - `createGatewayMealAi(opts?: { model?: LanguageModel; timeoutMs?: number }): MealAi` (model defaults to `MEAL_AI_MODEL`, timeout 20,000 ms via `abortSignal: AbortSignal.timeout(...)`)
  - `createFakeMealAi(): MealAi`
  - `type MealServices = { ai: MealAi; usda: UsdaClient | null }` (null usda means unavailable)
  - `getMealServices(env?: NodeJS.ProcessEnv): MealServices`

Gateway implementation: `generateText` with `Output.object({ schema })` for each call, zod schemas matching `ParsedLine[]` and `Resolution[]` wrapped in an object. Any thrown error (network, timeout, `NoObjectGeneratedError`) becomes `MealAiUnavailableError`. The module does not range-check numbers; Task 5 does.

Parse prompt rules (wording is the builder's): one entry per ingredient, `text` is the fragment as written; grams for the quantity as written, converting cups, spoons, pieces and millilitres using the food's own density, null if it cannot tell; assume a food is as bought (raw, dry) unless the text says cooked; `na` for foods with no raw or cooked form (oil, sauce); `packaged` for branded or processed products (sauces, wraps, yoghurt, cereals), otherwise `generic`; `savedId` only when a saved ingredient is the same food in the same state; `search` is a short USDA-style phrase for generic foods. Resolve prompt: for each item pick the candidate that is the same food in the same state, or null; when null (or always for packaged), give an estimate per 100 g.

Fake parser: split on commas and newlines; `^(\d+(?:\.\d+)?)\s*(g|ml)\s+(.+)$` gives grams; `^(\d+(?:\.\d+)?)\s+(.+)$` gives grams = number × 50; no leading number gives grams null. `state` is `cooked` if the name contains "cooked", otherwise `raw`; `kind` is `packaged` if the name contains sauce, wrap or yoghurt; `savedId` is the saved ref whose `normaliseName` equals the name's and whose state matches; `search` is the name. Fake resolver: the first candidate if any, else the estimate `{ kcal: 250, proteinG: 5, carbsG: 40, fatG: 8 }`.

Service selection:
- `LIFEOS_FAKE_AI === '1'`: fakes for both (throw if `VERCEL_ENV === 'production'`).
- else `NODE_ENV !== 'production'` and no `AI_GATEWAY_API_KEY`: fakes for both.
- else Gateway AI, and `createUsdaClient` when `USDA_API_KEY` is set, otherwise `usda: null`.

`.env.example` gains, with comments: `AI_GATEWAY_API_KEY=` (local only, Vercel uses OIDC), `USDA_API_KEY=` (free from api.data.gov), `LIFEOS_FAKE_AI=` ("1 for fake AI and USDA; never set on Vercel"). Playwright `webServer.env` gains `LIFEOS_FAKE_AI: '1'`.

- [ ] **Step 1: Write the failing tests:**
  - `gateway parse returns the model's lines` using `MockLanguageModelV4` returning a JSON object with one line; assert the parsed result and that the prompt sent includes the saved ingredient names.
  - `gateway errors become MealAiUnavailableError`: mock `doGenerate` throws.
  - `gateway resolve returns resolutions`.
  - `fake parse reads grams, counts and missing amounts`: `'200 g chicken breast, 2 egg, salt'` gives grams 200, 100 and null.
  - `fake parse marks sauce as packaged and matches a saved ref`.
  - `services: fake flag gives fakes`, `services: production without keys gives gateway and null usda`, `services: fake flag on Vercel production throws`.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/meal-ai.test.ts src/server/meal-services.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three modules and the config changes.
- [ ] **Step 4: Run** the same command, then `pnpm --filter web exec tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(server): meal AI through the AI Gateway, with fakes and service selection`.

---

### Task 5: Ingredients and the work-out pipeline

**Files:**
- Create: `apps/web/src/server/ingredients.ts`, `apps/web/src/server/work-out.ts`
- Test: `apps/web/src/server/ingredients.test.ts`, `apps/web/src/server/work-out.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 4; `ValidationError`, `NotFoundError`, `checkId` from plan 1; `kjToKcal`, `EnergyUnit`.
- Produces in `ingredients.ts`:
  - `type IngredientRow = typeof ingredient.$inferSelect`
  - `listSavedRefs(db, userId): Promise<SavedRef[]>`
  - `findByName(db, userId, name: string, state: IngredientState): Promise<IngredientRow | null>`
  - `createIngredient(db, userId, v: { name: string; state: IngredientState; kind: IngredientKind; per100g: Per100g; source: NutritionSource; usdaFdcId?: number | null }): Promise<IngredientRow>` (on a unique conflict returns the existing row unchanged)
  - `getIngredients(db, userId, ids: string[]): Promise<Map<string, IngredientRow>>`
  - `type FoodChoice = { kind: 'saved'; id: string; name: string; source: NutritionSource; per100g: Per100g } | { kind: 'usda'; fdcId: number; name: string; per100g: Per100g }`
  - `searchFoods(db, userId, query: string, services: MealServices): Promise<FoodChoice[]>` (saved matches on `normName` containing the query first, up to 8, then USDA up to 5; USDA unavailable gives saved only)
  - `type LineTarget = { ingredientId: string | null; name: string; state: IngredientState }`
  - `type MatchChoice = { kind: 'saved'; id: string } | { kind: 'usda'; fdcId: number }`
  - `applyMatch(db, userId, target: LineTarget, choice: MatchChoice, services: MealServices): Promise<string>` returns the ingredient id the line should point at
  - `type LabelInput = { value: number; unit: EnergyUnit; proteinG: number; carbsG: number; fatG: number }` (all per 100 g)
  - `applyLabel(db, userId, target: LineTarget, input: LabelInput): Promise<string>`
  - `deleteIfUnused(db, userId, ingredientId: string): Promise<void>`
- Produces in `work-out.ts`:
  - `type WorkedLine = { text: string; name: string; state: IngredientState; quantity: number | null; unit: string | null; grams: number | null; ingredient: { id: string; name: string; source: NutritionSource; per100g: Per100g } | null }` (null ingredient or null grams means "needs fixing")
  - `type Kept = Map<string, { grams: number | null; ingredientId: string | null }>` keyed by `normaliseName(sourceText)`
  - `workOut(db, userId, text: string, services: MealServices, kept?: Kept): Promise<WorkedLine[]>`

Fix rules (spec 8.2): `applyMatch` with `saved` checks the id belongs to the owner (else `NotFoundError('Ingredient')`) and returns it; the caller repoints and cleans up. With `usda` it calls `services.usda.get` (null usda or null result gives `NotFoundError('Food')`); if `target.ingredientId` is set it overwrites that ingredient's per-100 g values, sets `source 'usda'`, `kind 'generic'` and `usdaFdcId`, and returns the same id; otherwise it creates an ingredient from `target.name` and `target.state`. `applyLabel` converts kJ to kcal, validates with `per100gProblem` (ValidationError fields `value`, `proteinG`, `carbsG`, `fatG`, or `value` for the totals rule); if the target ingredient exists and its source is not `usda`, it updates it in place with `source 'label'`, `kind 'packaged'`; otherwise it finds or creates `"<target.name> (pack)"` (packaged, label) and sets its values.

Pipeline (spec 8.1), in order:
1. Trim `text`; empty or over 2,000 characters gives `ValidationError({ text })`.
2. `listSavedRefs`, then `services.ai.parse` (let `MealAiUnavailableError` propagate).
3. 0 lines gives `ValidationError({ text: "Couldn't find any ingredients in that." })`; over 40 gives `ValidationError({ text: 'Keep it to 40 ingredients.' })`.
4. Grams outside (0, 5,000] or not finite become null. An empty name means no ingredient.
5. For each line: a `kept` entry wins (no lookup); else a `savedId` present in the refs; else `findByName` on name and state; else the line is new.
6. Group new lines by `normaliseName(name)` plus state so a repeated food is resolved once. For generic groups with usda available, `usda.search(search ?? name)`; `UsdaUnavailableError` gives no candidates. Packaged groups get none.
7. If any groups are new, one `services.ai.resolve` call. A returned `fdcId` that is among that group's candidates creates a `usda` ingredient from the candidate; else a valid `estimate` (per `per100gProblem`) creates an `estimate` ingredient; else the group's lines need fixing.
8. Return lines in input order.

- [ ] **Step 1: Write the failing tests** (PGlite via `setup()`, fakes from Tasks 3 and 4 unless a test swaps in a stub):
  - `saved ingredient is reused with no lookup`: create "chicken breast" raw; stub AI whose `resolve` throws if called; `workOut('200 g chicken breast')` gives one line with that ingredient.
  - `new generic food comes from USDA`: `'100 g basmati rice'` gives source `usda`, kcal 365 per 100 g, and the ingredient is saved.
  - `packaged food gets an estimate`: `'40 g sweet chilli sauce'` gives source `estimate` with kcal 250.
  - `USDA down gives an estimate`: services with a usda stub that throws `UsdaUnavailableError`; `'100 g basmati rice'` gives source `estimate`.
  - `AI down throws and saves nothing`: parse throws `MealAiUnavailableError`; no ingredient rows exist afterwards.
  - `rejects out-of-range AI numbers`: stub parse returns grams 0, -5, 50000 and a packaged line; stub resolve returns an estimate of 2,000 kcal. Expected: all three grams null, the packaged line's ingredient null, no ingredient row with kcal 2,000.
  - `ignores an unknown savedId`: stub parse returns `savedId` of another user's ingredient; the line is treated as new.
  - `one ingredient for a repeated new food`: `'2 egg, 2 egg'` gives two lines pointing at the same id and one ingredient row.
  - `raw and cooked stay apart`: `'100 g basmati rice, 150 g cooked rice'` gives two different ingredients.
  - `limits`: empty text, 2,001 characters, and a stub parse returning 41 lines each give `ValidationError` on `text`.
  - `applyMatch usda overwrites in place`; `applyMatch saved returns that id`; `applyMatch rejects another owner's id`.
  - `label values in kJ`: on a new packaged target, `{ value: 1046, unit: 'kj', proteinG: 5, carbsG: 40, fatG: 8 }` stores kcal 250 (within 0.1).
  - `label on a USDA food makes a separate pack ingredient`: the USDA "bread" row is unchanged and a "bread (pack)" row exists.
  - `deleteIfUnused keeps a used ingredient`.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/ingredients.test.ts src/server/work-out.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both modules.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): ingredients and the work-out pipeline`.

---

### Task 6: Recipes

**Files:**
- Create: `apps/web/src/server/recipes.ts`
- Test: `apps/web/src/server/recipes.test.ts`

**Interfaces:**
- Consumes: Task 5 (`workOut`, `applyMatch`, `applyLabel`, `deleteIfUnused`, `getIngredients`), Task 1 maths.
- Produces:
  - `type RecipeInput = { name: string; portions: number; text: string; notes?: string }`
  - `saveRecipe(db, userId, id: string | null, input: RecipeInput, services: MealServices): Promise<string>`
  - `type LineView = { id: string; sourceText: string; name: string; state: IngredientState; grams: number | null; ingredient: { id: string; name: string; source: NutritionSource } | null; nutrition: Nutrition | null }`
  - `type RecipeView = { id: string; name: string; portions: number; ingredientText: string; notes: string | null; lines: LineView[]; total: Nutrition; perPortion: Nutrition; estimated: string[]; needsFixing: string[] }` (`estimated` and `needsFixing` are line names)
  - `getRecipe(db, userId, id): Promise<RecipeView>`
  - `listRecipes(db, userId): Promise<{ id: string; name: string; perPortionKcal: number; hasEstimate: boolean }[]>` (most recently updated first)
  - `setLineGrams(db, userId, lineId, grams: number): Promise<void>`
  - `matchLine(db, userId, lineId, choice: MatchChoice, services): Promise<void>`
  - `labelLine(db, userId, lineId, input: LabelInput): Promise<void>`
  - `removeLine(db, userId, lineId): Promise<void>`
  - `duplicateRecipe(db, userId, id): Promise<string>`
  - `deleteRecipe(db, userId, id): Promise<void>`

Rules: validation per the Global Constraints, ValidationError fields `name`, `portions`, `notes`, `text`. `saveRecipe` builds `kept` from the existing lines (by `normaliseName(sourceText)`), calls `workOut` before writing anything, then in one transaction upserts the recipe and replaces its lines. Every line function checks the line's recipe belongs to the owner (else `NotFoundError('Line')`) and bumps the recipe's `updatedAt`. `matchLine` with a saved choice different from the line's current ingredient repoints the line, then calls `deleteIfUnused` on the old one. `removeLine` also removes the first occurrence of the line's `sourceText` from `ingredientText`, along with one adjacent comma or line break, so a later reparse does not bring it back. Lines needing fixing count as zero in totals. `duplicateRecipe` copies without calling AI and appends " (copy)", trimming the name to fit 100 characters.

- [ ] **Step 1: Write the failing tests:**
  - `saves a recipe with totals and per portion`: `'200 g chicken breast, 100 g basmati rice, 40 g sweet chilli sauce'`, portions 2. Total kcal 212 + 365 + 100 = 677; per portion 338.5; `estimated` is `['sweet chilli sauce']`.
  - `AI down leaves an existing recipe untouched`.
  - `reparse keeps fixes on unchanged lines`: set the chicken line to 250 g and rematch the rice line to the fake "Rice, white, cooked"; resave with text gaining `, 1 egg`. Chicken stays 250 g, rice keeps its rematched values, the egg line is new.
  - `needs-fixing lines count as zero and are listed`.
  - `matchLine to a saved ingredient deletes the unused old one`.
  - `removeLine drops the fragment from the text`.
  - `duplicate copies lines and appends (copy)`; `delete removes the recipe and its lines`.
  - `another owner's recipe or line is NotFoundError`.
  - `validation`: portions 0, 1.5 and 51; empty name; notes of 1,001 characters.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/recipes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `recipes.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): recipes with reparse that keeps fixes`.

---

### Task 7: Logging from recipes and typed food

**Files:**
- Modify: `apps/web/src/server/food-log.ts`
- Test: `apps/web/src/server/food-log.test.ts`

**Interfaces:**
- Consumes: `getRecipe` (Task 6), `getIngredients` (Task 5), Task 1 maths, plan 1's `logDayFor`, `dayTooFarAhead`, `dayString`.
- Produces:
  - `estimateNote(items: { name: string; source: NutritionSource | null }[]): string | null` returns `"Estimated: a, b."`, `"Not counted: c."`, both joined by a space, or null.
  - `logRecipe(db, userId, input: { recipeId: string; portions: number; day?: Day }, now: Date): Promise<{ id: string; day: Day }>`
  - `type TypedLineInput = { name: string; grams: number; ingredientId: string }`
  - `logTyped(db, userId, input: { text: string; lines: TypedLineInput[]; day?: Day }, now: Date): Promise<{ id: string; day: Day }>`

Rules: both write one `food_log` row with `enteredUnit 'kcal'` and `enteredValue` equal to the kcal, so plan 1's `typedValue` shows it in the owner's unit. `logRecipe`: portions per the Global Constraints (ValidationError field `portions`, message "Choose 0.5 to 10 portions, in halves."); name is the recipe name, or `"<name>, <n> portions"` when portions is not 1, trimmed to 200; source `recipe`; `recipeId` set; `isEstimate` true when `estimated` or `needsFixing` is non-empty; `sourceNote` from `estimateNote`. `logTyped`: 1 to 40 lines, grams per the limits, every ingredient id must belong to the owner (else `ValidationError({ form: 'Something changed. Work it out again.' })`); nutrition is recalculated on the server from stored ingredients, never taken from the client; name is the trimmed text cut to 200 characters; source `text`. Day rules exactly as `addFoodEntry`.

- [ ] **Step 1: Write the failing tests:**
  - `logs a recipe portion`: the Task 6 recipe, portions 1.5: kcal 507.75, name "…, 1.5 portions", `isEstimate` true, note "Estimated: sweet chilli sauce."
  - `rejects 0.25, 0 and 10.5 portions`.
  - `logs in kcal, shows in the owner's unit`: entry has `enteredUnit 'kcal'`; `typedValue(entry, 'kj')` is the kJ figure rounded.
  - `editing keeps the recipe link, estimate flag and note`: `updateFoodEntry` on a recipe entry leaves `recipeId`, `isEstimate` and `sourceNote` as they were.
  - `deleting the recipe keeps the entry`: after `deleteRecipe`, the entry exists with the same kcal and `recipeId` null.
  - `logs typed food from stored values`: lines for 100 g egg and 50 g bread give kcal 143 + 126 = 269.
  - `typed food with another owner's ingredient is refused`.
  - `estimateNote` cases: none gives null; both kinds give "Estimated: a. Not counted: b."
- [ ] **Step 2: Run** `pnpm --filter web test src/server/food-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the additions.
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): log a recipe portion or typed food`.

---

### Task 8: Meals tab

**Files:**
- Create: `apps/web/src/app/(app)/meals/page.tsx`, `meals/new/page.tsx`, `meals/[id]/page.tsx`, `meals/actions.ts`; `apps/web/src/components/meals/recipe-form.tsx`, `line-list.tsx`, `nutrition-summary.tsx`
- Modify: `apps/web/src/components/bottom-tabs.tsx`, `icons.tsx`, `apps/web/src/app/(app)/form-fields.ts`
- Test: `apps/web/e2e/meals.spec.ts`

**Interfaces:**
- Consumes: Task 6 functions, `searchFoods`, `getMealServices`, `getProfile` (for the energy unit), plan 1's `readValues`, `failed`, `succeeded`, `EntryState`.
- Produces:
  - `TabId` gains `'meals'`; tabs in the order Today, Meals, Progress; `BowlIcon` in `icons.tsx` in the existing `Svg` style.
  - `revalidateScreens()` also revalidates `/meals`.
  - Server actions in `meals/actions.ts`: `saveRecipeAction(prev: EntryState, form: FormData): Promise<EntryState>` (fields `id`, `name`, `portions`, `text`, `notes`; redirects to `/meals/<id>` on success; `MealAiUnavailableError` returns `errors.form` with the exact Global Constraints message and keeps the values), `setLineGramsAction`, `matchLineAction`, `labelLineAction`, `removeLineAction`, `duplicateRecipeAction`, `deleteRecipeAction`, and `searchFoodsAction(query: string): Promise<FoodChoice[]>`.
  - `LineList` and `LineFixPanel` in `line-list.tsx`, used again by Task 9. `LineFixPanel` props: `{ line: { name: string; grams: number | null; source: NutritionSource | null }; unit: EnergyUnit; onGrams(g: number): Promise<void>; onMatch(choice: MatchChoice): Promise<void>; onLabel(input: LabelInput): Promise<EntryState | void>; onRemove(): Promise<void> }`.

Screens (spec 8.1 to 8.3): the list shows name, per-portion energy, an `estimate` mark, a "New meal" primary button, and a name filter once there are more than 10 recipes. `new` shows `RecipeForm` (name, "Makes" portions defaulting to 1, ingredients textarea, notes folded under `MoreDetail`-style details) with a "Work it out" primary button showing "Working it out" while pending. `[id]` shows the name and portions, `LineList` (each row: grams, name, energy and source badge; tapping opens `LineFixPanel` with Amount, Match (search box calling `searchFoodsAction`, results labelled `saved` or `USDA`), Label values, Remove), a `NutritionSummary` with total and per-portion energy and P, C, F grams, a line "Not counted until fixed: …" when lines need fixing, and Edit (reopens `RecipeForm` filled in), Duplicate, and Delete with a confirm step. All energy shows in the owner's unit via `EnergyText`.

- [ ] **Step 1: Write the failing e2e test** `e2e/meals.spec.ts` (uses `setProfile`, storage state as `today.spec.ts`):
  - `builds a meal and fixes a line`: Meals tab, New meal, name "Chicken rice bowl", Makes 2, ingredients `200 g chicken breast, 100 g basmati rice, 40 g sweet chilli sauce`, Work it out. Expect URL `/meals/<uuid>`, three rows, the sauce row showing `estimate`, per portion `339 kcal`. Open the sauce row, Label values: 300 kcal, 1 / 60 / 0 g, save. Expect the badge `label` and per portion `349 kcal`. Back on Meals the list shows "Chicken rice bowl".
  - `keeps the text when a line cannot be read`: ingredients `salt`; Work it out; the row shows `needs fixing` and "Not counted until fixed: salt".
- [ ] **Step 2: Run** `pnpm --filter web e2e e2e/meals.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the screens, actions, tab and icon.
- [ ] **Step 4: Run** `pnpm --filter web e2e`, `pnpm --filter web lint` and `pnpm --filter web exec tsc --noEmit`. Expected: all PASS, including the existing specs.
- [ ] **Step 5: Commit** `feat(ui): Meals tab with the meal builder and line fixes`.

---

### Task 9: Today's food panel

**Files:**
- Create: `apps/web/src/components/food-panel.tsx`
- Modify: `apps/web/src/components/quick-add.tsx`, `apps/web/src/components/entry-forms.tsx`, `apps/web/src/app/(app)/today/actions.ts`, `apps/web/src/app/(app)/today/page.tsx`
- Test: `apps/web/e2e/today.spec.ts`

**Interfaces:**
- Consumes: `workOut`, `applyMatch`, `applyLabel`, `searchFoods`, `logRecipe`, `logTyped`, `listRecipes`, `LineList`, `LineFixPanel`, `NutritionSummary`.
- Produces:
  - Today actions: `workOutTypedAction(text: string): Promise<{ lines: WorkedLine[] } | { error: string; field?: 'text' }>`, `matchTypedLineAction(target: LineTarget, choice: MatchChoice): Promise<WorkedLine['ingredient']>`, `labelTypedLineAction(target: LineTarget, input: LabelInput)`, `logTypedAction(input: { text: string; lines: TypedLineInput[]; day?: string }): Promise<EntryState>`, `logRecipeAction(prev: EntryState, form: FormData): Promise<EntryState>` (fields `recipeId`, `portions`, `day`).
  - `FoodPanel({ unit, defaultDay, recipes })` where `recipes` is `listRecipes` output, passed down from `TodayPage` through `QuickAdd`.
  - `FoodEntry` gains `isEstimate: boolean` and `sourceNote: string | null`; `FoodRow` shows an `estimate` mark and the note under the name.

Layout of the "Add food" sheet, top to bottom (spec 8.4 and 8.5): "What did you eat?" text field (`name="text"`, focused when the sheet opens) with "Work it out"; once worked out, `LineList` with fix panels held in client state, a `NutritionSummary` total, and "Log it" and "Change" buttons. Then "Log a saved meal": a select of recipes (most recently updated first, as `listRecipes` returns), portions (number input, step 0.5, default 1), and day folded away as in `FoodFields`; hidden when there are no recipes, with a link "Build a meal" to `/meals/new` instead. Then plan 1's manual form folded under "Enter kcal yourself". `QuickAdd`'s focus effect focuses the first element with `data-autofocus` instead of `input[name="name"]`.

- [ ] **Step 1: Update and extend `e2e/today.spec.ts`:**
  - In the existing tests, open "Enter kcal yourself" before using the "Add food" form.
  - `logs typed food`: open Add food, the text field is focused, type `2 egg, 50 g bread`, Work it out, expect a total of `269 kcal`, Log it, expect Eaten to rise by 269 kcal and an entry named "2 egg, 50 g bread". Delete it at the end so later tests start from 0.
  - `logs a saved meal`: create "Chicken wrap" (Makes 1, `200 g chicken breast, 50 g tortilla wrap`) through the Meals screens. The e2e specs share one database and `meals.spec.ts` runs first and gives the sauce label values, so this test uses a wrap, which no earlier test fixes. Log 1.5 portions on Today and expect the entry "Chicken wrap, 1.5 portions" with an `estimate` mark and Eaten up by 506 kcal ((212 + 125) × 1.5 = 505.5, shown rounded). Delete it at the end.
  - The AI-unavailable path is not reachable with the fake; the unit tests in Tasks 5 and 6 cover it.
- [ ] **Step 2: Run** `pnpm --filter web e2e e2e/today.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the panel, actions and row changes.
- [ ] **Step 4: Run** `pnpm --filter web e2e`, `pnpm --filter web e2e:pwa`, `pnpm --filter web test`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(ui): type what you ate and log a saved meal on Today`.

---

### Task 10: Keys and live check (owner checkpoint)

**Files:**
- Modify: `README.md` (env var notes for plan 2)

- [ ] **Step 1: Owner** creates a USDA FoodData Central key at api.data.gov/signup and adds `USDA_API_KEY` to the Vercel project `lifeos` for Production.
- [ ] **Step 2: Owner** checks that AI Gateway is enabled for the Vercel team. Deployments authenticate by OIDC, so no Gateway key is set in Vercel. Confirm `LIFEOS_FAKE_AI` is not set in Vercel.
- [ ] **Step 3: Update `README.md`** with the three env vars and the note that local dev uses fakes unless `AI_GATEWAY_API_KEY` is set in `apps/web/.env.local`. Commit `docs: plan 2 env vars`.
- [ ] **Step 4: Push and deploy** (the owner approves the push; pushes to `main` deploy). Production migration as in plan 1's deploy notes.
- [ ] **Step 5: Live check on the phone:** build a three-ingredient meal and confirm USDA badges appear for generic foods and `estimate` for a sauce; log one portion on Today; type one line of food and log it. Report what was seen.
