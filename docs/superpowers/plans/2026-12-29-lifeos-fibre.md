# Fibre Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record fibre with every food logged, show it against a daily target on Today and Week, and show food without a figure as not known instead of as zero.

**Architecture:** A food's or dish's own figures carry `fibreG: number | null`. A total carries grams known plus the calories of food whose fibre is not known. They are two types, so the compiler finds every place that must choose. All rules about fibre sit in one pure module, `domain/fibre.ts`. Saved foods are filled in once by a step at the end of the existing morning price job.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-29-lifeos-fibre-design.md`

## Global Constraints

- Work on branch `fibre`. Paths are relative to `apps/web`. Run commands from `apps/web`.
- Ships as one release. Nothing is pushed until every task is done and the owner says so.
- A gap is never shown as 0 g, and a partly known total never reads as complete.
- Missing or odd fibre from an automatic source never stops a food being saved or logged, and never makes its other macros count as missing.
- No change to calories, the deficit, the forecast, carbs, macro targets or meal suggestions. `MACRO_KEYS` stays protein, fat and carbs.
- No extra AI request while logging.
- One migration, `0013_fibre`. It only adds columns. If `main` has a 0013 by then, take the next number.
- The none rule: when a food has real figures but no fibre figure, an AI answer of exactly 0 makes it 0 g. Any other answer leaves it not known.
- Typed fibre per 100 g outside 0 to 100: "Fibre per 100 g must be between 0 and 100 g." The same from an automatic source becomes not known.
- Days roll over at 04:00: "today" is always `logDayFor(now)`. Every query for a screen is scoped by the owner's `user_id`; the morning job covers all owners, as prices do.
- Figure boxes are `type="text" inputMode="decimal"`, read through `typedNumber`. Tap targets are at least 44 px (`min-h-11`).
- Copy: South African English, no em or en dashes, plain words.
- Never put `DATABASE_URL` in `.env.local`. The repo is public: no personal figures in tests.
- Run unit tests with `--maxWorkers=4`. Only one e2e run at a time (port 3100). Do not start lint while an e2e run is starting.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push.

## Where this plan settles the design

1. **A figure the owner clears in My foods stays cleared.** Clearing marks the food as looked up, so the morning job does not put the figure back.
2. **A form sent without a fibre field at all** (a page left open since before the release) leaves a saved food's or an entry's fibre alone. Only a box that was there and is empty means "clear".
3. **A food unlinked from its Woolworths product** has no page to read, so it goes straight to the none rule.
4. **When the price run is skipped** because another is going, the fibre step is skipped too. That other run does it.
5. **A Woolworths page that is gone, or that robots.txt disallows,** counts as "no fibre row", so the food is not tried for ever.
6. **Lookups get the first 20 of the 40 seconds and the AI the other 20.** At 3 to 6 seconds a page, a morning covers about four pages. The 06:30 run does the next few.
7. **The 25 kcal allowance** also applies to a planned day's totals on Week, since those are a day. It does not apply to a single meal.
8. **Not known, to a screen reader,** is spoken as "Fibre not known, target 27 g". Without that the bar would be read out as 0.

## Review Focus

1. The owner clears a wrong fibre figure in My foods: the next morning it is still clear. (Tasks 3 and 7)
2. A page left open since before the release saves a food or an entry: the fibre already stored is not wiped. (Tasks 3 and 4)
3. A slow Woolworths page or USDA call in the morning job: the job ends within its 40 seconds, and that food is tried again. (Task 7)
4. A wholly unknown meal logged as 0.3 of a portion reads "not known", not "at least 0 g", whatever floating point does. (Task 1)
5. A food whose Woolworths link was removed, and two foods sharing one product: both are settled, with one page read for the pair. (Task 7)

## Files

| File | Job |
|---|---|
| `src/domain/nutrition.ts` | the two types; adding up and scaling |
| `src/domain/fibre.ts` (new) | every rule: range, none rule, states, storing, the saving rules |
| `src/domain/macros.ts`, `targets.ts`, `goal-plan.ts` | the day's and week's fibre; the target |
| `src/domain/dish-figures.ts` | scaling, correcting and lightening a dish |
| `src/db/schema.ts`, `drizzle/0013_fibre.sql` | the columns |
| `src/server/usda.ts`, `meal-ai.ts`, `work-out.ts`, `photo.ts`, `src/shops/woolworths/parse.ts` | where figures come from |
| `src/server/ingredients.ts`, `my-foods.ts`, `shop/catalogue.ts`, `suggest-log.ts` | saving foods |
| `src/server/food-log.ts` | logging and editing entries |
| `src/server/week.ts`, `profile.ts`, `goals.ts`, `plan.ts` | day figures and the target |
| `src/server/eat-out/*` | menus, checked dishes, logging a dish |
| `src/server/fibre-fill.ts` (new), `src/app/api/shop/refresh/route.ts` | the morning step |
| `src/components/macro-text.ts` and the panels, forms and pages in Tasks 8 and 9 | showing and typing it |

---

### Task 1: Figures, totals and storage

**Files:**
- Create: `src/domain/fibre.ts`, `drizzle/0013_fibre.sql` (generated)
- Modify: `src/domain/nutrition.ts`, `src/db/schema.ts`, and every file the compiler then names
- Test: `src/domain/fibre.test.ts` (new), `src/domain/nutrition.test.ts`, `src/domain/suggest.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // nutrition.ts
  export type MacroFigures = { kcal: number; proteinG: number; carbsG: number; fatG: number };
  /** A food's or a dish's own figures. `fibreG` null: not known. */
  export type Figures = MacroFigures & { fibreG: number | null };
  export type Per100g = Figures;
  /** A total: the fibre known, and the calories of the food whose fibre is not known. */
  export type Nutrition = MacroFigures & { fibreG: number; fibreUnknownKcal: number };
  export function forGrams(per100: Per100g, grams: number): Nutrition; // addUp, divide, times keep their signatures
  // fibre.ts
  export const FIBRE_PER_100G_MESSAGE = 'Fibre per 100 g must be between 0 and 100 g.';
  /** A figure from an automatic source: the number when it is from 0 to `max`, else null. */
  export function cleanFibre(g: unknown, max?: number): number | null; // max defaults to 100
  /** The none rule. */
  export function fibreOrNone(found: number | null, aiSays: number | null | undefined): number | null;
  export type TotalFibre = { kcal: number; fibreG: number; fibreUnknownKcal: number };
  /** As stored on an entry: null means the whole entry is not known. */
  export type StoredFibre = { fibreG: number | null; fibreUnknownKcal: number };
  export function storedFibre(total: TotalFibre): StoredFibre;
  export function totalFibre(row: StoredFibre & { kcal: number }): { fibreG: number; fibreUnknownKcal: number };
  export type FibreState = 'complete' | 'partly' | 'unknown';
  export function fibreState(n: TotalFibre): FibreState;
  /** The same day with 25 kcal or less of unknown food ignored. */
  export function withoutSmallGap<T extends TotalFibre>(day: T): T;
  ```
- Columns, all `doublePrecision` unless said: `ingredient.fibreG` (`fibre_g`), `ingredient.fibreCheckedAt` (`fibre_checked_at`, timestamp with time zone), `product.fibreG`, `foodLog.fibreG`, `foodLog.fibreUnknownKcal` (`fibre_unknown_kcal`, not null, default 0), `foodLogLine.fibrePer100g` (`fibre_per_100g`), `restaurantDish.fibreG`, `profile.fibreG` (integer). All but `fibreUnknownKcal` may be null.

- [ ] **Step 1: Write the failing tests**

```ts
// fibre.test.ts
const beans = { kcal: 127, proteinG: 9, carbsG: 16, fatG: 0.5, fibreG: 7.4 };
const wrap = { kcal: 110, proteinG: 3, carbsG: 20, fatG: 2, fibreG: null };
const water = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: null };

describe('adding up fibre', () => {
  it('keeps the grams known apart from the calories not known', () => {
    const total = addUp([forGrams(beans, 200), forGrams(wrap, 100)]);
    expect(total).toMatchObject({ kcal: 364, fibreUnknownKcal: 110 });
    expect(total.fibreG).toBeCloseTo(14.8, 9);
    expect(fibreState(total)).toBe('partly');
  });
  it('scales both', () => {
    const half = divide(addUp([forGrams(beans, 200), forGrams(wrap, 100)]), 2);
    expect(half.fibreG).toBeCloseTo(7.4, 9);
    expect(half.fibreUnknownKcal).toBe(55);
  });
  it('is complete with no gap, and food without calories never makes one', () => {
    expect(fibreState(addUp([forGrams(beans, 200), forGrams(water, 500)]))).toBe('complete');
    expect(fibreState(addUp([]))).toBe('complete');
  });
  it('is not known, not "at least 0", for any share of a meal without figures', () => {
    const meal = addUp([forGrams(wrap, 33.3), forGrams(wrap, 71.7), forGrams(water, 100)]);
    for (const share of [0.1, 0.3, 0.7, 1.15, 3]) {
      const eaten = times(divide(meal, 3), share);
      expect(fibreState(eaten)).toBe('unknown');
      expect(storedFibre(eaten)).toEqual({ fibreG: null, fibreUnknownKcal: 0 });
    }
  });
  it('is partly known when the known part is 0 g', () => {
    expect(fibreState({ kcal: 300, fibreG: 0, fibreUnknownKcal: 110 })).toBe('partly');
  });
});

it('stores a total and reads it back', () => {
  for (const total of [{ kcal: 364, fibreG: 14.8, fibreUnknownKcal: 110 }, { kcal: 110, fibreG: 0, fibreUnknownKcal: 110 }]) {
    expect(totalFibre({ kcal: total.kcal, ...storedFibre(total) })).toEqual({ fibreG: total.fibreG, fibreUnknownKcal: total.fibreUnknownKcal });
  }
  // An entry from before the release.
  expect(totalFibre({ kcal: 420, fibreG: null, fibreUnknownKcal: 0 })).toEqual({ fibreG: 0, fibreUnknownKcal: 420 });
});
it('ignores up to 25 kcal without a figure in a day', () => {
  expect(withoutSmallGap({ kcal: 900, fibreG: 12, fibreUnknownKcal: 25 }).fibreUnknownKcal).toBe(0);
  expect(withoutSmallGap({ kcal: 900, fibreG: 12, fibreUnknownKcal: 26 }).fibreUnknownKcal).toBe(26);
});
it('takes an automatic figure only from 0 to 100', () => {
  expect([0, 7.4, 100, 100.1, -0.1, Number.NaN, null, undefined, '3'].map((g) => cleanFibre(g))).toEqual([0, 7.4, 100, null, null, null, null, null, null]);
  expect(cleanFibre(140, 1000)).toBe(140);
});
it('lets the AI say a food has none, and nothing else', () => {
  expect(fibreOrNone(null, 0)).toBe(0);
  for (const says of [3, 0.1, null, undefined]) expect(fibreOrNone(null, says)).toBeNull();
  expect(fibreOrNone(2.6, 0)).toBe(2.6);
});

// suggest.test.ts
it('suggests the same with fibre figures as without', () => {
  const shape = (list: ReturnType<typeof suggestMeals>) =>
    list.map((s) => [idsOf(s), s.score, s.kind === 'mix' ? s.parts.map((p) => p.grams) : null]);
  const withFibre = realistic.map((f, i) => ({ ...f, per100g: { ...f.per100g, fibreG: i } }));
  for (const aim of [owners, tight]) expect(shape(suggestMeals(aim, withFibre, []))).toEqual(shape(suggestMeals(aim, realistic, [])));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/domain/fibre.test.ts src/domain/suggest.test.ts --maxWorkers=4`
Expected: FAIL, `./fibre` does not exist.

- [ ] **Step 3: Write the types, `domain/fibre.ts` and the columns**

`forGrams` gives a food with null fibre 0 g and all its calories unknown. `fibreState` compares unknown with total calories to within 0.01 kcal, and is `unknown` only when `fibreG` is 0 as well. `per100gProblem`, `energyMismatch` and `macrosAgree` take `MacroFigures` and do not look at fibre. Then `npm run db:generate -- --name fibre`.

Expected: `drizzle/0013_fibre.sql` with only `ADD COLUMN` lines, eight of them.

- [ ] **Step 4: Follow the compiler**

Run: `npx tsc --noEmit`. It names each place that builds figures or totals. For each:
- Reads of a row fill `fibreG` from its column (`per100gOf`, `toEntryLine`, `dishView`), and `logNutrition` in `plan.ts` uses `totalFibre(l)`.
- Dish figures (`DishView.figure`, `CheckedDish.figure`, `lighter.saves`, `ListedFigures`, everything in `eat-out/`) are `Figures`, not `Nutrition`.
- A source not connected yet gives `fibreG: null`: USDA, the Woolworths parser, the label reader, official menus, the fakes, the form actions. Tasks 2 to 6 replace these.
- `per100gSchema` in `meal-ai.ts` and `figures` in `restaurant-ai.ts` gain `fibreG` as a nullable number.
- Test fixtures gain `fibreG: null`, through the file's own helper where it has one (`food`, `est`, `listed`, `planned`). No existing expected value may change in any other way.

- [ ] **Step 5: Run everything**

Run: `npx tsc --noEmit` and `npx vitest run --maxWorkers=4`
Expected: no type errors; all tests pass.

- [ ] **Step 6: Commit**

```bash
git add -A . && git commit -m "feat(fibre): figures that may be missing, totals that say so, and the columns"
```

---

### Task 2: Where figures come from

**Files:**
- Modify: `src/server/usda.ts`, `usda-fake.ts`, `meal-ai.ts`, `meal-ai-fake.ts`, `work-out.ts`, `photo.ts`, `src/shops/woolworths/parse.ts`
- Test: `src/server/usda.test.ts`, `meal-ai.test.ts`, `work-out.test.ts`, `photo.test.ts`, `src/shops/woolworths/parse.test.ts`

**Interfaces:**
- Consumes: `cleanFibre`, `fibreOrNone` (Task 1).
- Produces: `per100gFromUsda`, `UsdaCandidate.per100g`, `WorkedLine.ingredient.per100g`, `LabelDraft.per100g` and `parseProductState(...).per100g` all with a true `fibreG`. `LabelReading` gains `fibreG: number | null`.

- [ ] **Step 1: Write the failing tests**

```ts
// usda.test.ts
it('reads fibre in both shapes, and leaves it not known when USDA gives none', () => {
  const base = [{ nutrientId: 1008, value: 127 }, { nutrientId: 1003, value: 9 }, { nutrientId: 1005, value: 16 }, { nutrientId: 1004, value: 0.5 }];
  expect(per100gFromUsda([...base, { nutrientId: 1079, value: 7.4 }])?.fibreG).toBe(7.4);
  expect(per100gFromUsda([...base, { nutrient: { id: 1079 }, amount: 0 }])?.fibreG).toBe(0);
  expect(per100gFromUsda(base)?.fibreG).toBeNull();
  expect(per100gFromUsda([...base, { nutrientId: 1079, value: 140 }])).toMatchObject({ kcal: 127, fibreG: null });
});

// work-out.test.ts
describe('fibre', () => {
  const hit = (fibreG: number | null) => ({ fdcId: 1, description: 'Chicken, raw', per100g: { ...per100g, fibreG } });
  const work = async (usdaFibre: number | null, aiFibre: number | null | undefined) => {
    const estimate = aiFibre === undefined ? null : { ...per100g, fibreG: aiFibre };
    const s = stubAi([line({ name: 'chicken', search: 'chicken', estimate })], async (i) => [{ key: i[0].key, fdcId: 1, estimate: null }]);
    const [l] = await workOut(db, userId, 'chicken', { ...s, usda: { search: async () => [hit(usdaFibre)], get: async () => null } });
    return l.ingredient;
  };
  it.each([[2.6, 0, 2.6], [null, 0, 0], [null, 3, null], [null, null, null], [null, undefined, null]])(
    'USDA %s with the AI saying %s is %s', async (usda, ai, want) => {
      expect(await work(usda, ai)).toMatchObject({ source: 'usda', per100g: { fibreG: want } });
    });
  it('keeps an estimate whose fibre is empty or out of range, without the fibre', async () => {
    for (const fibreG of [null, 140]) {
      const [l] = await workOut(db, userId, 'x', { ...stubAi([line({ name: `food ${fibreG}`, estimate: { ...per100g, fibreG } })]), usda: null });
      expect(l.ingredient).toMatchObject({ source: 'estimate', per100g: { kcal: 100, fibreG: null } });
    }
  });
});

// photo.test.ts
it('reads the fibre on a label, scaled like the rest, and never asks for a check over it', () => {
  expect(labelPer100g({ ...per100, fibreG: 8.2 }).per100g?.fibreG).toBe(8.2);
  expect(labelPer100g({ ...perServing, fibreG: 4 })).toMatchObject({ per100g: { fibreG: 8 }, needsCheck: false });
  expect(labelPer100g({ ...per100, fibreG: null })).toMatchObject({ per100g: { fibreG: null }, needsCheck: false });
  expect(labelPer100g({ ...per100, fibreG: 180 })).toMatchObject({ per100g: { kcal: 200, fibreG: null }, needsCheck: false });
});

// parse.test.ts: the first `per100g` test, on the saved product page, also gets
expect(p?.per100g?.fibreG).toBe(10.7);
it('gives a page without a fibre row its other figures', () => {
  const raw = fixture('woolworths-product-state.json');
  raw.pdp.productInfo.multiAttributes = raw.pdp.productInfo.multiAttributes.filter((m: { text?: string }) => m.text !== 'Dietary fibre#');
  expect(parseProductState(raw)?.per100g).toMatchObject({ proteinG: 12.7, fibreG: null });
});

// meal-ai.test.ts
it('tells every reader what has no fibre, and never to guess a label', () => {
  for (const prompt of [PARSE_SYSTEM_PROMPT, EATEN_SYSTEM_PROMPT, PHOTO_SYSTEM_PROMPT, SUGGEST_SYSTEM_PROMPT, RESOLVE_SYSTEM_PROMPT]) {
    expect(prompt).toContain('It is 0 for plain meat, fish, eggs, plain dairy, oils and sugar.');
  }
  expect(PHOTO_SYSTEM_PROMPT).toContain('Never estimate the fibre on a label.');
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/server/usda.test.ts src/server/work-out.test.ts src/server/photo.test.ts src/server/meal-ai.test.ts src/shops/woolworths/parse.test.ts --maxWorkers=4`
Expected: FAIL on each new test; the old ones pass.

- [ ] **Step 3: Read fibre from USDA and Woolworths**

`usda.ts`: nutrient 1079, missing is null, through `cleanFibre`. `parse.ts`: the NUTRITIONAL row whose lower-cased, trimmed text matches `/^dietary fibre[^a-z]*$/`, through `cleanFibre`; it is not one of the figures that must all be present.

- [ ] **Step 4: Ask the AI, in the requests already made**

One shared rule, `FIBRE_RULE`, added to `FIELD_RULES` and to `RESOLVE_SYSTEM_PROMPT`, whose lists of estimate figures now also name fibreG:

```ts
export const FIBRE_RULE =
  '- "fibreG" is grams of dietary fibre per 100 g. It is 0 for plain meat, fish, eggs, plain dairy, oils and sugar. It is not 0 for anything crumbed, filled, sauced or made from any other plant. Do not change kcal or carbsG for it. Null when you cannot tell.';
```

Added to the label rules in `PHOTO_SYSTEM_PROMPT`:

```ts
'- "fibreG" on a label is the dietary fibre it prints, in the same column as the other figures. "Less than 0.5 g" is 0.5. Never estimate the fibre on a label. With no fibre row it is 0 for plain meat, fish, eggs, plain dairy, oils and sugar, and null for anything else.',
```

The label object in `photoSchema` and `LabelReading` gain nullable `fibreG`.

- [ ] **Step 5: Apply the none rule in `work-out.ts`**

`usableEstimate` returns `fibreG: cleanFibre(e.fibreG)`. A matched candidate is saved with `fibreG: fibreOrNone(candidate.per100g.fibreG, group.estimate?.fibreG)`.

- [ ] **Step 6: Give the fakes fibre**

USDA fakes, in their order: 0, 1.3, 0.4, 0, 6.7, 0, 6, 0. `TEST_LABEL`: null, so tests can type it. Fake `resolve` estimate: 4. Ideas: chicken 0, rice 0.4, egg 0, toast 7.

- [ ] **Step 7: Run the tests, then commit**

Run: the command from Step 2, then `npx tsc --noEmit`
Expected: PASS, no type errors.

```bash
git add -A . && git commit -m "feat(fibre): read it from USDA, labels, Woolworths pages and the AI's estimates"
```

---

### Task 3: Saving foods

**Files:**
- Modify: `src/domain/fibre.ts`, `src/domain/nutrition.ts` (`LabelFigures`, `labelProblem`), `src/server/ingredients.ts`, `my-foods.ts`, `shop/catalogue.ts`, `suggest-log.ts`
- Test: `src/domain/fibre.test.ts`, `src/domain/nutrition.test.ts`, `src/server/ingredients.test.ts`, `my-foods.test.ts`, `shop/catalogue.test.ts`, `suggest-log.test.ts`

**Interfaces:**
- Consumes: Task 1; product pages with fibre (Task 2).
- Produces:
  ```ts
  // nutrition.ts: LabelFigures gains
  /** Null: the box was empty. Left out: the form had no fibre box. */
  fibreG?: number | null;
  // fibre.ts
  export function fibreProblem(g: number | null | undefined): string | null;
  /** True when a typed figure is the stored one as its box shows it, to one decimal. */
  export function sameAsShown(stored: number | null, typed: number): boolean;
  /** Fibre to save from a label over the food already there. A blank box never wipes a figure, unless it was an estimate above 0. */
  export function fibreToSave(existing: { source: NutritionSource; fibreG: number | null } | null, typed: number | null | undefined): number | null;
  ```
  `checkLabel(input)` still returns `Per100g`. A fibre problem is reported under the field `fibreG`.

- [ ] **Step 1: Write the failing tests**

```ts
// fibre.test.ts
it.each([
  [{ source: 'label', fibreG: 10.74 }, null, 10.74],
  [{ source: 'label', fibreG: 10.74 }, undefined, 10.74],
  [{ source: 'label', fibreG: 10.74 }, 10.7, 10.74], // untouched box
  [{ source: 'label', fibreG: 10.74 }, 9, 9],
  [{ source: 'estimate', fibreG: 3 }, null, null],
  [{ source: 'estimate', fibreG: 0 }, null, 0],
  [null, null, null],
  [null, 4, 4],
] as const)('over %o a label with %s saves %s', (existing, typed, want) => expect(fibreToSave(existing, typed)).toBe(want));

// ingredients.test.ts
it('a rescan with a blank fibre box keeps the figure the food has', async () => {
  const label = { value: 400, unit: 'kcal' as const, proteinG: 10, carbsG: 50, fatG: 5 };
  const id = await saveLabelFood(db, userId, 'Muesli', { ...label, fibreG: 10.7 });
  await saveLabelFood(db, userId, 'Muesli', { ...label, value: 410, fibreG: null });
  expect((await getIngredients(db, userId, [id])).get(id)).toMatchObject({ kcal: 410, fibreG: 10.7 });
});
it('refuses typed fibre out of range by field', async () => {
  const err = await saveLabelFood(db, userId, 'Muesli', { value: 400, unit: 'kcal', proteinG: 10, carbsG: 50, fatG: 5, fibreG: 101 }).catch((e) => e);
  expect(err.fields).toEqual({ fibreG: 'Fibre per 100 g must be between 0 and 100 g.' });
});
it('a match to another source clears the memory of a lookup, a rescan of the same label does not', async () => {
  // set fibreCheckedAt on a label food, rescan it: still set. applyMatch it to USDA 9000007: fibreG 6, fibreCheckedAt null.
});

// my-foods.test.ts; `usdaFood` takes fibreG in its figures
describe('fibre', () => {
  const RICE = { kcal: 130, proteinG: 2.68, carbsG: 28.2, fatG: 0.3 };
  const same = { value: 130, unit: 'kcal' as const, proteinG: 2.7, carbsG: 28.2, fatG: 0.3 };
  const row = async (id: string) => (await db.select().from(ingredient).where(eq(ingredient.id, id)))[0];
  const save = (id: string, label: LabelInput) => updateFood(db, userId, id, edit('Rice', { label }));

  it('changing only the fibre keeps a USDA food a USDA food', async () => {
    const id = await usdaFood('Rice', { ...RICE, fibreG: null });
    await save(id, { ...same, fibreG: 0.4 });
    expect(await row(id)).toMatchObject({ source: 'usda', usdaFdcId: 123, kcal: 130, proteinG: 2.68, fibreG: 0.4 });
  });
  it('an untouched box, or a form without one, leaves the exact figure', async () => {
    const id = await usdaFood('Rice', { ...RICE, fibreG: 0.44 });
    await save(id, { ...same, fibreG: 0.4 });
    expect((await row(id)).fibreG).toBe(0.44);
    await save(id, { ...same, value: 150 }); // no fibre field at all
    expect(await row(id)).toMatchObject({ source: 'label', kcal: 150, fibreG: 0.44 });
  });
  it('clearing the box clears the figure for good', async () => {
    const id = await usdaFood('Rice', { ...RICE, fibreG: 0.4 });
    await save(id, { ...same, fibreG: null });
    expect((await row(id)).fibreG).toBeNull();
    expect((await row(id)).fibreCheckedAt).not.toBeNull();
  });
  it('a box that was blank and stays blank leaves the food to be looked up', async () => {
    const id = await usdaFood('Rice', { ...RICE, fibreG: null });
    await save(id, { ...same, fibreG: null });
    expect((await row(id)).fibreCheckedAt).toBeNull();
  });
});

// catalogue.test.ts; `make` takes a fibre figure, `plain` is a product with macros and no fibre, checked at T0
it.each([[0, 0], [3, null], [null, null]])('an estimate at %s g linked to a page without fibre is %s', async (had, want) => {
  const chicken = await make('chicken', 'estimate', userId, had);
  await linkProduct(db, userId, services, chicken.id, await plain(), T0);
  expect((await db.select().from(ingredient).where(eq(ingredient.id, chicken.id)))[0]).toMatchObject({ source: 'product', fibreG: want, fibreCheckedAt: null });
});
it('takes the page’s fibre on linking and on "use these figures"', async () => { /* rolled oats: 10.7 both ways, and product.fibreG is 10.7 */ });

// suggest-log.test.ts, on suggestionInputSchema
it('takes a new line with no fibre, or an odd one, as not known', () => {
  // the "new line" input of the test above: without fibreG, with null, with 140 -> fibreG null; with 2.6 -> 2.6
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/domain src/server/ingredients.test.ts src/server/my-foods.test.ts src/server/shop/catalogue.test.ts src/server/suggest-log.test.ts --maxWorkers=4`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement the label rules in `ingredients.ts`**

`checkLabel` and `labelProblem` report `fibreProblem` last. `upsertNamed` and `overwrite` read the row they will write. A label `Fix` saves `fibreToSave(row, typed)`; a USDA `Fix` saves the food's own figure, even when that is null. Both set `fibreCheckedAt` to null when the source or the USDA number changes, and otherwise leave it.

- [ ] **Step 4: Implement `updateFood`**

Fibre does not count in `figuresChanged`, so it never changes the source by itself. Left out, or `sameAsShown`: not written. Null over a figure: written as null with `fibreCheckedAt` now. Null over null: not written. A number: written. When the other figures make the food a label food, `fibreCheckedAt` becomes null unless the owner cleared the box in the same save.

- [ ] **Step 5: Implement products and suggestions**

`linkProduct` and `useProductNutrition` set fibre in the same update as the other figures: the product's, or else 0 when the food was at 0, or else null; with `fibreCheckedAt` null. In `suggest-log.ts` the zod field is optional and goes through `cleanFibre`, so an old page is never refused.

- [ ] **Step 6: Run the tests, then commit**

Run: the command from Step 2, then `npx tsc --noEmit`
Expected: PASS, no type errors.

```bash
git add -A . && git commit -m "feat(fibre): save it with foods, and never wipe a figure by accident"
```

---

### Task 4: Logged entries

**Files:**
- Modify: `src/domain/fibre.ts`, `src/server/food-log.ts`
- Test: `src/domain/fibre.test.ts`, `src/server/food-log.test.ts`, `src/server/plan-log.test.ts`

**Interfaces:**
- Consumes: `storedFibre`, `totalFibre`, `sameAsShown`, `saveLabelFood` with its kept figure (Tasks 1 and 3).
- Produces:
  ```ts
  // food-log.ts: FoodInput gains
  /** Null: the box was empty. Left out: the form had no fibre box. */
  fibreG?: number | null;
  // fibre.ts
  /** An entry's fibre after its total was edited by hand. */
  export function editedFibre(before: StoredFibre, typed: number | null | undefined, kcal: number): StoredFibre;
  ```
  Rows from `listFood` carry `fibreG` and `fibreUnknownKcal`; `EntryLine.per100g.fibreG` comes from the line.

- [ ] **Step 1: Write the failing tests**

```ts
// fibre.test.ts
describe('editedFibre', () => {
  const partly = { fibreG: 14.83, fibreUnknownKcal: 110 };
  it.each([
    ['untouched', partly, 14.8, 364, partly],
    ['untouched, fewer calories', partly, 14.8, 90, { fibreG: 14.83, fibreUnknownKcal: 90 }],
    ['no box on the form', partly, undefined, 364, partly],
    ['changed is the whole entry', partly, 20, 364, { fibreG: 20, fibreUnknownKcal: 0 }],
    ['cleared', partly, null, 364, { fibreG: null, fibreUnknownKcal: 0 }],
    ['blank stays blank', { fibreG: null, fibreUnknownKcal: 0 }, null, 300, { fibreG: null, fibreUnknownKcal: 0 }],
    ['filled in', { fibreG: null, fibreUnknownKcal: 0 }, 6, 300, { fibreG: 6, fibreUnknownKcal: 0 }],
  ])('%s', (_n, before, typed, kcal, want) => expect(editedFibre(before, typed, kcal)).toEqual(want));
});

// food-log.test.ts; `food(name, kcal, fibreG = null)` gains its last argument
describe('fibre', () => {
  it('typed food keeps what is known, what is not, and each food’s figure', async () => {
    // 200 g beans (127 kcal, 7.4) and 100 g wrap (110 kcal, null)
    expect(entry).toMatchObject({ fibreUnknownKcal: 110 });
    expect(entry.fibreG).toBeCloseTo(14.8, 9);
    expect(entry.lines.map((l) => l.per100g.fibreG)).toEqual([7.4, null]);
  });
  it('a meal’s portion scales both, and one with no figures at all is not known', async () => {
    // the same two foods as a 2 portion meal, 1 portion: fibreG 7.4, fibreUnknownKcal 55; wrap alone, 0.3 portions: null and 0
  });
  it('a rescanned label with a blank box logs the figure the food kept', async () => {
    await saveLabelFood(db, userId, 'Muesli', { ...label, fibreG: 10 });
    const { id } = await logLabel(db, userId, { name: 'Muesli', label: { ...label, fibreG: null }, grams: 50 }, now);
    expect(await entryOf(id)).toMatchObject({ fibreG: 5, fibreUnknownKcal: 0 });
  });
  it('new amounts use the entry’s own figures, not the saved food’s', async () => {
    // log 200 g beans, change the saved beans to 1 g fibre, set the line to 100 g: fibreG 7.4
  });
  it('a typed total takes fibre with or without macros, and refuses more than 1,000 g', async () => {
    // {fibreG: 6} -> 6 with proteinG null; {} -> null; {fibreG: 1001} -> fields.fibreG 'Fibre must be from 0 to 1,000 g.'
  });
  it('editing a total follows the box, and another owner’s entry is still not found', async () => {
    // logged beans and wrap: update with fibreG 14.8 and value 500 -> 14.8 known, 110 not known; with null -> null
  });
});

// plan-log.test.ts
it('confirming a planned meal stores both fibre figures', async () => {
  // the 2 portion meal above, planned for the owner and confirmed: fibreG 7.4, fibreUnknownKcal 55
});
```

Where a body is a comment, the comment gives the case and the values to assert, through that file's own setup.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/domain/fibre.test.ts src/server/food-log.test.ts src/server/plan-log.test.ts --maxWorkers=4`
Expected: FAIL; stored fibre is null and `editedFibre` is missing.

- [ ] **Step 3: Implement**

- `logRecipe`, `logTyped`, `logLabel` and `updateFoodLines` spread `storedFibre(total)` into the entry. `lineValues` writes `fibrePer100g`.
- `logLabel` reads the food back after `saveLabelFood` and uses its fibre for the line and the total.
- `foodSchema` gains `fibreG: macro('Fibre').nullish()`. `addFoodEntry` stores the number or null.
- `updateFoodEntry` reads the row inside its transaction, then stores `editedFibre(row, typed, kcal)`.
- `tooBigToEdit` does not look at fibre.

- [ ] **Step 4: Run the tests, then commit**

Run: the command from Step 2, then `npx tsc --noEmit`
Expected: PASS, no type errors.

```bash
git add -A . && git commit -m "feat(fibre): store it with every logged entry"
```

---

### Task 5: The day, the week and the target

**Files:**
- Modify: `src/domain/macros.ts`, `targets.ts`, `goal-plan.ts`, `src/server/week.ts`, `profile.ts`, `goals.ts`
- Test: `src/domain/macros.test.ts`, `targets.test.ts`, `goal-plan.test.ts`, `src/server/week.test.ts`, `profile.test.ts`, `goals.test.ts`

**Interfaces:**
- Consumes: `totalFibre`, `withoutSmallGap`, `TotalFibre` (Task 1); entry columns (Task 4).
- Produces:
  ```ts
  // targets.ts
  export function defaultFibre(intakeKcal: number): number;
  // macros.ts
  /** `sameAsMacros`: the food without fibre is exactly the food without macros. */
  export type DayFibre = TotalFibre & { sameAsMacros: boolean };
  // MacroFood gains fibreG: number | null; fibreUnknownKcal: number
  // DayMacros gains fibre: DayFibre  (what `eaten` counts, with a small gap already ignored)
  export type WeekFibre = { counted: number; average: number; target: number; onTargetDays: number; atLeast: boolean };
  // WeekMacroSummary gains fibre: WeekFibre | null
  export function weekMacroSummary(days: DayMacros[], targets: Macros[], fibreTarget: number): WeekMacroSummary;
  // week.ts, on the ok result (build and loadWeekForecast): fibreTarget: number
  // goal-plan.ts: PlanOption.macros gains fibreG: number; TypedMacros gains fibreG: number | null
  // profile.ts: ProfileInput gains fibreG: number | null
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// targets.test.ts
it.each([[1600, 25], [1900, 27], [2600, 36]])('at %s kcal the fibre target is %s g', (kcal, g) => expect(defaultFibre(kcal)).toBe(g));

// macros.test.ts
const f = (kcal: number, fibreG: number | null, unknown = 0, macros = true) =>
  ({ kcal, proteinG: macros ? 10 : null, carbsG: macros ? 10 : null, fatG: macros ? 5 : null, fibreG, fibreUnknownKcal: unknown });
const fibreOn = (food: MacroDayInput['food'], plannedMeals: MacroPlanned[] = []) =>
  computeDayMacros(week({ '2026-12-15': { food, planned: plannedMeals } }), NOW)[1].fibre;

describe('the day’s fibre', () => {
  it('adds up known grams and unknown calories, with planned meals whose time has passed', () => {
    // planned(): 300 kcal, fibre 5 g known, nothing unknown
    expect(fibreOn([f(254, 14.8), f(420, null)], [planned('breakfast', 30), planned('dinner', 40)]))
      .toMatchObject({ kcal: 974, fibreG: 19.8, fibreUnknownKcal: 420, sameAsMacros: false });
  });
  it('ignores a black coffee', () => {
    expect(fibreOn([f(900, 12), f(5, null)]).fibreUnknownKcal).toBe(0);
  });
  it('knows when the food without macros is the food without fibre', () => {
    expect(fibreOn([f(500, 8), f(350, null, 0, false)])).toMatchObject({ fibreUnknownKcal: 350, sameAsMacros: true });
    expect(fibreOn([f(500, 8), f(350, null, 0, false), f(100, null)]).sameAsMacros).toBe(false);
    // Typed with fibre and no macros, beside as many calories with macros and no fibre.
    expect(fibreOn([f(350, 6, 0, false), f(350, null)]).sameAsMacros).toBe(false);
  });
});

describe('the week’s fibre', () => {
  const NOW_WED = new Date('2026-12-16T18:00:00Z');
  const summary = (...foods: MacroDayInput['food'][]) => {
    const days = computeDayMacros(week(Object.fromEntries(foods.map((food, i) => [WEEK[i], { food }]))), NOW_WED);
    return weekMacroSummary(days, days.map(() => ({ proteinG: 176, fatG: 70, carbsG: 190 })), 27);
  };
  it('counts days with at least half their calories known', () => {
    const s = summary([f(1000, 25)], [f(1000, 20), f(1000, null)], [f(900, 10), f(1000, null)]);
    expect(s.counted).toHaveLength(3);
    expect(s.fibre).toEqual({ counted: 2, average: 22.5, target: 27, onTargetDays: 1, atLeast: true });
  });
  it('is on target from 90%', () => {
    expect(summary([f(1000, 24.3)], [f(1000, 24.2)]).fibre?.onTargetDays).toBe(1);
  });
  it('is null when no day has enough known, as in a week before the release', () => {
    expect(summary([f(1000, null)], [f(1000, null)]).fibre).toBeNull();
  });
});

// week.test.ts, in 'maintenance and muscle gain'; `example` takes typed fibreG
it('sets one fibre target for the week, which a workout does not raise', async () => {
  await example();
  await setGoal(db, userId, { kind: 'maintenance', paceValue: 0, targetWeightKg: 80 });
  await addWorkout(db, userId, { name: 'Run', kcal: 300, minutes: 60, day: '2026-12-27' }, sunday);
  expect((await load()).fibreTarget).toBe(29); // 14 g for each 1,000 of 2,106 kcal
});
it('uses the owner’s own fibre target', async () => { /* typed 40 -> fibreTarget 40 */ });
it('counts the fibre of logged food', async () => { /* 350 kcal typed with 6 g -> macroDays[i].fibre {kcal: 350, fibreG: 6, fibreUnknownKcal: 0} */ });

// profile.test.ts
it('takes a whole fibre target from 1 to 100, or none', async () => {
  // 0, 101 and 27.5 -> fields.fibreG 'Fibre must be a whole number from 1 to 100 g.'; 30 and null are saved
});

// goal-plan.test.ts
it('puts the fibre target beside the macros, or the owner’s own', () => {
  const m = plan(72).recommended!;
  expect(m.macros.fibreG).toBe(defaultFibre(m.eatKcal));
  expect(plan(72, null, { typed: { proteinG: null, fatG: null, carbsG: null, fibreG: 40 } }).recommended!.macros.fibreG).toBe(40);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/domain src/server/week.test.ts src/server/profile.test.ts src/server/goals.test.ts --maxWorkers=4`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement**

`defaultFibre` is `Math.max(25, Math.round((intakeKcal * 14) / 1000))`. The week's target is `profile.fibreG ?? defaultFibre(forecast.dailyTarget.intake)`. `sameAsMacros` looks at each entry, not at the two sums: every entry without macros is wholly without fibre, every other entry and passed meal has no gap, and there is a gap. A day whose calories are 0 counts for the week as fully known.

- [ ] **Step 4: Run the tests, then commit**

Run: the command from Step 2, then `npx tsc --noEmit`
Expected: PASS, no type errors.

```bash
git add -A . && git commit -m "feat(fibre): the day, the week and a daily target"
```

---

### Task 6: Restaurants

**Files:**
- Modify: `src/domain/dish-figures.ts`, `src/server/eat-out/official-menus.ts`, `menus.ts`, `dishes.ts`, `log-dish.ts`, `restaurant-ai.ts`, `restaurant-ai-fake.ts`
- Test: the test file beside each

**Interfaces:**
- Consumes: `Figures`, `cleanFibre`, `StoredFibre` (Task 1).
- Produces: `fibreG` on `OfficialDish.figure`, `DishView.figure`, `CheckedDish.figure` and `lighter.saves`. `correctDish` accepts `fibreG: number | null | undefined`, where null and undefined both mean scale.

- [ ] **Step 1: Write the failing tests**

```ts
// dish-figures.test.ts; `est` and `listed` gain a last argument, fibreG = null
it('fills missing fibre from the estimate, scaled, and keeps a gap a gap', () => { // inside describe('settleMenu')
  expect(firstOf({ listed: listed(500), estimate: est(1000, 40, 80, 50, 6) }).figure.fibreG).toBe(3);
  expect(firstOf({ listed: listed(500, null, null, null, 9), estimate: est(500, 20, 40, 25, 6) }).figure.fibreG).toBe(9);
  expect(firstOf({ listed: listed(500), estimate: est(500, 20, 40, 25, null) }).figure.fibreG).toBeNull();
});
it('scales fibre when the owner leaves it blank', () => {
  expect(correctedFigure(est(1000, 40, 80, 50, 8), listed(500)).fibreG).toBe(4);
  expect(correctedFigure(est(1000, 40, 80, 50, null), listed(500)).fibreG).toBeNull();
  expect(correctedFigure(est(1000, 40, 80, 50, null), listed(500, null, null, null, 7)).fibreG).toBe(7);
});
it('takes off the fibre a lighter order saves, never below 0, and only when both are known', () => {
  const left = (has: number | null, saves: number | null) => lighterFigure(est(800, 40, 90, 30, has), est(200, 10, 40, 5, saves))?.fibreG;
  expect([left(9, 4), left(3, 4), left(null, 4), left(9, null)]).toEqual([5, 0, null, null]);
});

// official-menus.test.ts; `figures` gains fiber?: number, Nando's `per100g` gains fibre?: string
it('reads Burger King’s fibre, but not a 0 on a main or side full of carbs', () => {
  const item = (name: string, nutrition: unknown) => ({ name, nutrition, chosen: null });
  const dishes = burgerKingDishes({ result: { sections: [
    { name: 'Burgers', entries: [item('Whopper', figures(567, 33, 51, 25, 3.1)), item('Boerewors Burger', figures(600, 25, 54, 30, 0)),
      item('Nuggets', figures(250, 14, 15, 15, 0)), item('No row', figures(500, 20, 40, 25))] },
    { name: 'Beverages', entries: [item('Cola', figures(128, 0, 33, 0, 0))] },
    { name: 'Desserts', entries: [item('Sundae', figures(300, 5, 45, 10, 0))] },
  ] } });
  expect(dishes.map((d) => [d.name, d.figure.fibreG])).toEqual([['Whopper', 3.1], ['Boerewors Burger', null], ['Nuggets', 0], ['No row', null], ['Cola', 0], ['Sundae', 0]]);
});
it('scales Nando’s fibre to the serving and reads "<0.2" as 0.2', () => {
  // quarter chicken, 160 g with "<0.2" -> 0.3; Spicy Rice with "1.9" -> scaled to its serving, one decimal;
  // a dish without the part -> null, and the list of names in the test above stays as it is
});
it('gives Steers and Roman’s dishes no fibre figure', () => {
  // every dish of each file's existing Steers and Roman's bodies: figure.fibreG is null
});

// menus.test.ts, dishes.test.ts, log-dish.test.ts
it('saves the menu’s fibre, and takes a draft from an old page without it', async () => {
  // a dish at fibreG 6 is saved at 6; the same draft with the key deleted from its figure is saved at null
});
it('leaves a corrected dish’s fibre alone when the menu is refreshed', async () => {
  // corrected to 4 g, menu read again at 6 g: still 4, basis 'owner'
});
it('gives a checked dish and its lighter way the AI’s fibre, or none', async () => {
  // AI figures with fibreG 9 and lighter 4 -> dish.figure 9, lighter.saves 4; with null for both -> null, and lighter.saves.proteinG null is still 0
});
it('logs a dish’s fibre, and one without as not known', async () => {
  // figure fibreG 6 -> entry {fibreG: 6, fibreUnknownKcal: 0}; null -> {fibreG: null, fibreUnknownKcal: 0}
});

// restaurant-ai.test.ts
it('asks for fibre in the same requests', () => {
  for (const prompt of [READ_SYSTEM_PROMPT, ESTIMATE_SYSTEM_PROMPT, CHECK_SYSTEM_PROMPT]) expect(prompt).toContain('"fibreG"');
});
```

Where a body is a comment, the comment gives the case and the values to assert, through that file's own setup and fake answers.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/domain/dish-figures.test.ts src/server/eat-out --maxWorkers=4`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement the rules**

- `fillMacros` also fills fibre. `lighterFigure` as tested. In `lighterWay` a missing fibre saving stays null, unlike a missing macro.
- Burger King: `nutrition.fiber`; a published 0 on type `main` or `side` with more than 20 g of carbs is null. `wholeFigure` takes the fibre last, through `cleanFibre(g, MAX_MACRO_G)`, and never refuses a dish over it.
- Nando's: `NANDOS_PARTS` gains `fibre: 'dietary fibre'`. A number may start with "<" for fibre only.
- Every zod field for fibre that comes back from a page or an AI answer is optional and goes through `cleanFibre(g, 1000)`. The owner's typed box uses `macro('Fibre')`.
- `log-dish.ts` stores `fibreG` as it is and leaves the unknown calories at 0.

Prompt lines:

```ts
// READ, in the list of figures: "fibreG" joins "fatG", and is
'- "fibreG" is the dietary fibre the results give for that dish, or null. Never estimate it.',
// ESTIMATE and CHECK
'- "fibreG" is grams of dietary fibre in the whole portion. It is 0 for plain meat, fish, eggs, plain dairy, oils and sugar. It is not 0 for anything crumbed, filled, sauced or made from any other plant. Null when you cannot tell.',
// CHECK, for "lighter": "with the energy, macros and fibre that saves"
```

- [ ] **Step 4: Run the tests, then commit**

Run: the command from Step 2, then `npx tsc --noEmit`
Expected: PASS, no type errors.

```bash
git add -A . && git commit -m "feat(fibre): restaurant menus, checked dishes and lighter orders"
```

---

### Task 7: Filling in saved foods in the morning

**Files:**
- Create: `src/server/fibre-fill.ts`
- Modify: `src/app/api/shop/refresh/route.ts`
- Test: `src/server/fibre-fill.test.ts` (new), `src/app/api/shop/refresh/route.test.ts`

**Interfaces:**
- Consumes: `ingredient.fibreCheckedAt` (Tasks 1 and 3), `cleanFibre`, `fibreOrNone`, `UsdaClient.get`, `ShopClient.getProduct`, `MealAi.resolve`.
- Produces:
  ```ts
  export type FillServices = { ai: MealAi; usda: UsdaClient | null; shop: ShopClient | null };
  /** Looks saved foods' fibre up once. Never throws for a source that fails; that food is tried again next run. */
  export async function fillFibre(db: Db, services: FillServices, opts: { now: () => Date; lookupMs?: number }): Promise<void>; // lookupMs defaults to 20_000
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// fibre-fill.test.ts
// add(name, over): inserts an ingredient at 100 kcal without fibre, `over` sets source, usdaFdcId and so on.
// page(id): a product row with a pagePath. row(id): the ingredient now.
// ai(says): resolve answers every item with fibreG says(item.name) and records the items it was sent.
// usda(byId): get answers from a map of fibre figures, null for a food USDA no longer has. shop(byPath): getProduct likewise.

it.each([
  // source, what its own source gives, the AI's answer, fibre in the end
  ['usda', 7.4, 5, 7.4], ['usda', null, 0, 0], ['usda', null, 3, null],
  ['product', 10.7, 5, 10.7], ['product', null, 0, 0], ['product', null, 3, null],
  ['label', undefined, 0, 0], ['label', undefined, 3, null],
  ['estimate', undefined, 3, 3], ['estimate', undefined, 0, 0], ['estimate', undefined, null, null], ['estimate', undefined, 140, null],
])('%s food, source %s, AI %s: %s', async (source, own, says, want) => {
  // run once: fibreG is `want`, fibreCheckedAt is set, and kcal, source and the other figures are as they were
});

it('asks once: a second run calls nothing', async () => {
  // one food of each source, AI says 3: after run 2, get, getProduct and resolve were each called once
});
it('does not touch a food with a figure, or one the owner cleared', async () => {
  // fibreG 5; and fibreG null with fibreCheckedAt set, through updateFood with a blank box
});
it('takes at most 30 USDA foods, 10 pages and one AI request of 20 foods', async () => {
  // 31 USDA foods with a figure, 11 products, 21 label foods -> 30 gets, 10 pages, 1 resolve of 20 items; run 2 takes the 1, 1 and 1 left
});
it('reads one page for two foods on the same product, and saves it on the product', async () => {
  // 1 getProduct; both foods and product.fibreG are 10.7
});
it('settles a food that was unlinked, or whose page is gone or disallowed, by the none rule', async () => {
  // source 'product' with nutritionProductId null; ShopUnavailableError with status 404; ShopBlockedError 'robots'.
  // AI says 0: all three are 0 and marked, and a fourth food on a good page after them still gets its 10.7
});
it('keeps an edit the owner makes while it runs', async () => {
  // usda.get sets the food's fibreG to 9 before it answers 7.4 -> 9. Same with the source changed to label -> not written, not marked.
});
it('one source failing leaves its foods for next time and the others filled', async () => {
  // usda throws UsdaUnavailableError; shop throws ShopBlockedError 'blocked'; ai throws MealAiUnavailableError, one at a time.
  // each time: fillFibre resolves, that source's food has fibreCheckedAt null, the others have a figure, and a second run with it working fills it
});
it('no USDA key or no shop leaves those foods for next time', async () => {
  // usda null, shop null: both foods have fibreCheckedAt null and were not sent to the AI
});
it('stops waiting for slow lookups, still asks the AI, and tries the slow food again next run', async () => {
  // usda.get never answers; lookupMs 50; an estimate food is filled, the USDA food has no fibreCheckedAt, and the call ends under 1 s
});
it('writes nothing for a lookup that answers after the time was up', async () => {
  // usda.get answers 7.4 after fillFibre has ended: fibreG and fibreCheckedAt are still null
});

// route.test.ts: wrap refreshPrices and fillFibre in spies that call through unless told otherwise
it('fills fibre after the prices and answers as before', async () => {
  // an estimate food without fibre; JSON is still exactly { outcome, priced, notFound }; the food has fibreG 4 (the fake AI)
});
it.each([['ok', true], ['blocked', false], ['error', false]])('after a price run that is %s, Woolworths is used: %s', async (outcome, used) => {
  // refreshPrices answers { runId, outcome, priced: 0, notFound: 0 }; fillFibre's services.shop is null exactly when `used` is false
});
it('does not run when the price run was skipped', async () => {
  // outcome 'skipped': fillFibre not called, status 200
});
it('a failure in it never changes the answer', async () => { /* fillFibre rejects: status 200, same JSON */ });
```

Where a body is a comment, the comment gives the case and the values to assert.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/server/fibre-fill.test.ts src/app/api/shop/refresh/route.test.ts --maxWorkers=4`
Expected: FAIL, `./fibre-fill` does not exist.

- [ ] **Step 3: Implement `fillFibre`**

1. Pick foods with `fibreG` null and `fibreCheckedAt` null, oldest first by `createdAt` and `id`: 30 `usda` with a number; those on the first 10 products with a page path; and 20 others (label, estimate, and any food with no number or page).
2. Look up for up to `lookupMs`: USDA five at a time, pages one after another through the one client. The two parts run side by side, and each stops at its first real failure. A page saves its fibre on the product too. Answers that arrive after the time is up are dropped.
3. A found figure is written at once. A food whose source has none joins the front of the AI list. The list is cut to 20 and sent once through `ai.resolve` with no candidates.
4. An AI answer settles all 20: an estimate food takes `cleanFibre(answer)`, any other `fibreOrNone(null, answer)`. A food missing from a good answer counts as not known. If the request fails, none of them are marked.
5. Every write sets `fibreG` and `fibreCheckedAt` together, only `where` both are still null and the source, USDA number and product are what they were when picked.

Failures go to `logUnexpected` and are not thrown.

- [ ] **Step 4: Call it from the route**

After `refreshPrices`, in its own `try`, unless the outcome is `skipped`: `fillFibre(getDb(), { ...getMealServices(), shop: outcome === 'ok' ? client : null }, { now: () => new Date() })`. The answer is unchanged.

- [ ] **Step 5: Run the tests, then commit**

Run: the command from Step 2, then `npx tsc --noEmit`
Expected: PASS, no type errors.

```bash
git add -A . && git commit -m "feat(fibre): fill in saved foods after the morning price run"
```

---

### Task 8: Showing it

**Files:**
- Modify: `src/components/macro-text.ts`, `macro-panel.tsx`, `goal-text.ts`, `week/week-macros.tsx`, `meals/nutrition-summary.tsx`, `food-lines-form.tsx`, `src/app/(app)/today/page.tsx`, `week/page.tsx`, `meals/foods/page.tsx`
- Test: `src/components/macro-text.test.ts`, `goal-text.test.ts`

**Interfaces:**
- Consumes: `DayFibre`, `WeekFibre`, `fibreTarget` (Task 5); `fibreState`, `withoutSmallGap` (Task 1).
- Produces:
  ```ts
  // macro-text.ts
  export function fibreRow(day: DayFibre, target: number): { label: 'Fibre'; figure: string; meter: string; end: string | null; fill: number };
  export type GapLine = { kcal: number; text: 'logged without macros' | 'logged without fibre' | 'logged without macros or fibre' };
  export function gapLines(kcalWithoutMacros: number, day: DayFibre): GapLine[];
  export function weekFibreLine(fibre: WeekFibre | null, countedDays: number): { label: 'Fibre'; average: string; onTarget: string | null };
  /** For lists on one line: "Fibre 8 g", "Fibre at least 8 g" or "Fibre not known". */
  export function fibreText(total: TotalFibre): string;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// macro-text.test.ts
const day = (kcal: number, fibreG: number, fibreUnknownKcal = 0, sameAsMacros = false) => ({ kcal, fibreG, fibreUnknownKcal, sameAsMacros });
describe('fibreRow', () => {
  it.each([
    ['nothing logged', day(0, 0), '0 / 27 g', '27 g left', 'Fibre 0 of 27 g'],
    ['complete', day(900, 18.2), '18 / 27 g', '9 g left', 'Fibre 18 of 27 g'],
    ['partly known', day(900, 18.2, 420), 'at least 18 / 27 g', '9 g left', 'Fibre at least 18 of 27 g'],
    ['reached', day(900, 33), '33 / 27 g', '6 g over', 'Fibre 33 of 27 g'],
    ['reached, partly known', day(900, 33, 420), 'at least 33 / 27 g', '6 g over', 'Fibre at least 33 of 27 g'],
    ['not known', day(420, 0, 420), 'not known / 27 g', null, 'Fibre not known, target 27 g'],
  ])('%s', (_n, d, figure, end, meter) => expect(fibreRow(d, 27)).toMatchObject({ figure, end, meter }));
  it('has an empty bar when not known and a full one when reached', () => {
    expect(fibreRow(day(420, 0, 420), 27).fill).toBe(0);
    expect(fibreRow(day(900, 33), 27).fill).toBe(1);
  });
});
it('says once what is missing when it is the same food', () => {
  expect(gapLines(350, day(850, 8, 350, true))).toEqual([{ kcal: 350, text: 'logged without macros or fibre' }]);
  expect(gapLines(350, day(850, 8, 450))).toEqual([{ kcal: 350, text: 'logged without macros' }, { kcal: 450, text: 'logged without fibre' }]);
  expect(gapLines(0, day(850, 8, 420))).toEqual([{ kcal: 420, text: 'logged without fibre' }]);
  expect(gapLines(0, day(850, 8))).toEqual([]);
});
describe('weekFibreLine', () => {
  const w = { counted: 4, average: 22.4, target: 27, onTargetDays: 3, atLeast: true };
  it('says at least, and how many days had enough known', () => {
    expect(weekFibreLine(w, 6)).toEqual({ label: 'Fibre', average: 'avg at least 22 g a day of 27 g', onTarget: 'on target 3 of 4 days with enough known' });
    expect(weekFibreLine({ ...w, counted: 1, onTargetDays: 1, atLeast: false }, 1)).toEqual({ label: 'Fibre', average: 'avg 22 g a day of 27 g', onTarget: 'on target 1 of 1 day' });
  });
  it('says so when no day has enough', () => {
    expect(weekFibreLine(null, 5)).toEqual({ label: 'Fibre', average: 'Not enough of your food has a fibre figure yet.', onTarget: null });
  });
});
it('writes a total on one line', () => {
  expect([day(300, 8.3), day(300, 8.3, 110), day(300, 0, 300)].map(fibreText)).toEqual(['Fibre 8 g', 'Fibre at least 8 g', 'Fibre not known']);
});

// goal-text.test.ts: the three expected macros lines become
'Protein 160 g, fat 64 g, carbs 135 g, fibre 25 g'
'Protein 144 g, fat 64 g, carbs 294 g, fibre 33 g'
'Protein 128 g, fat 64 g, carbs 255 g, fibre 29 g'
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components --maxWorkers=4`
Expected: FAIL on the new and changed tests.

- [ ] **Step 3: Implement the wording and put it on the screens**

- `MacroPanel` takes `fibre: DayFibre` and `fibreTarget: number` and shows a fourth row under Carbs, always in the normal colour. Its meter has `aria-valuetext` equal to the words after "Fibre " in `meter`, so a bar that is not known is not read out as 0. `gapLines` replaces the "logged without macros" line. Today and a past day pass `week.macroDays[i].fibre` and `week.fibreTarget`.
- `WeekMacros` gets a Fibre row after Carbs. A null `onTarget` shows no second line.
- `NutritionSummary`, the total in `food-lines-form.tsx` and the planned day's line on Week end with " · " and `fibreText(total)`. The planned day passes `withoutSmallGap(total)`.
- My foods shows "no fibre figure" in the row's detail when `per100g.fibreG` is null.
- Suggestion cards (`suggest-text.ts`) and the menu list stay as they are.

- [ ] **Step 4: Run the tests, then commit**

Run: `npx vitest run src/components --maxWorkers=4`, `npx tsc --noEmit`, `npm run lint`
Expected: PASS, no type errors, no lint errors.

```bash
git add -A . && git commit -m "feat(fibre): show it on Today, Week, meals, My foods and the goal cards"
```

---

### Task 9: Typing it

**Files:**
- Modify: `src/components/meals/line-list.tsx`, `label-food.tsx`, `foods/food-form.tsx`, `entry-forms.tsx`, `eat-out/dish-more.tsx`; `src/app/(app)/form-fields.ts`, `today/actions.ts`, `today/page.tsx`, `meals/foods/actions.ts`, `eat-out/actions.ts`, `settings/actions.ts`, `settings/settings-form.tsx`, `settings/page.tsx`
- Test: `src/components/meals/line-list.test.ts`, `src/app/(app)/form-fields.test.ts` (new if there is none), `src/app/(app)/eat-out/actions.test.ts`

**Interfaces:**
- Consumes: `LabelInput.fibreG`, `FoodInput.fibreG`, `ProfileInput.fibreG`, `correctDish` (Tasks 3 to 6); `fibreText` (Task 8).
- Produces: `labelStart(...)` returns `fibreG: string` as well. In `form-fields.ts`:
  ```ts
  /** A number, null for an empty box, or undefined when the form had no such box (a page from before the release). */
  export function boxed(form: FormData, name: string): number | null | undefined;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// line-list.test.ts
it('starts the fibre box with one decimal, or empty when not known', () => {
  const p = { kcal: 380, proteinG: 13, carbsG: 68, fatG: 6.5 };
  expect(labelStart({ ...p, fibreG: 10.74 }, 'kcal').fibreG).toBe('10.7');
  expect(labelStart({ ...p, fibreG: 0 }, 'kcal').fibreG).toBe('0');
  expect(labelStart({ ...p, fibreG: null }, 'kcal').fibreG).toBe('');
  expect(labelStart(null, 'kcal').fibreG).toBe('');
});
// form-fields.test.ts
it('tells an empty box from a missing one', () => {
  const form = new FormData();
  form.set('empty', ' '); form.set('comma', '10,7'); form.set('odd', 'abc');
  expect(boxed(form, 'gone')).toBeUndefined();
  expect(boxed(form, 'empty')).toBeNull();
  expect(boxed(form, 'comma')).toBe(10.7);
  expect(boxed(form, 'odd')).toBeNaN();
});
// eat-out/actions.test.ts
it('passes a typed fibre figure on, and a blank one as scale', async () => { /* as the existing carbs test in this file */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/meals src/app --maxWorkers=4`
Expected: FAIL on the new tests.

- [ ] **Step 3: Add the boxes**

Every box is labelled "Fibre (g)" and comes after Fat, except in Settings, where it comes after Carbs. Where a row held three boxes, use `grid-cols-2`, so four fit a phone.

| Form | Starts with | Sends |
|---|---|---|
| Label screen, Label values | `labelStart` | the number, or null when empty |
| My foods | `labelStart` | `boxed(form, 'fibreG')` |
| Add food | empty | `boxed` |
| Edit entry, under "Macros and day" | `optionalText(entry.fibreG)` | `boxed` |
| Restaurant dish | empty | the number, or nothing |
| Settings, "Fibre (g)" | the owner's own, with the suggestion as placeholder | whole number or null |

- The label screen's "per 100 g" line ends "Fibre 10.7 g" or "Fibre not known", and its total ends with `fibreText(total)`. An empty box never holds up Log it or Save, and does not count in `filled`. An odd one shows its message.
- The box opens "Macros and day" when it holds a value or an error, as the others do.
- `SCALE_NOTE` becomes "Leave protein, carbs, fat and fibre blank to scale them." `failedField` knows "Fibre".
- Settings' placeholder comes from the same `defaultFibre` call as the week's target.
- `today/page.tsx` passes each entry's `fibreG` on.

- [ ] **Step 4: Run the tests, then commit**

Run: `npx vitest run src/components src/app --maxWorkers=4`, `npx tsc --noEmit`, `npm run lint`
Expected: PASS, no type errors, no lint errors.

```bash
git add -A . && git commit -m "feat(fibre): boxes to type it in"
```

---

### Task 10: Browser tests, full checks and one live check

**Files:**
- Create: `e2e/fibre.spec.ts`
- Modify: `e2e/macros.spec.ts`, `e2e/eat-out.spec.ts` (the two changed lines of copy)

- [ ] **Step 1: Write the browser tests**

In `e2e/fibre.spec.ts`, each cleaning up what it logs and saves in `finally`, as `macros.spec.ts` does:

1. `types the fibre on a label, logs it, and Today follows`: scan "Test muesli" on Today, type 10,7 in "Fibre (g)" (with the comma), check the total at 90 g ends "Fibre 10 g", log it. The Fibre meter goes from 0 to 10 and reads "10 / " the target. Then add "Oats" at 350 kcal by hand: the row starts "at least 10 / " and the panel says "350 kcal logged without macros or fibre". Edit Oats, type 6 in "Fibre (g)", save: "at least" is gone, the row shows 16, and the panel says "350 kcal logged without macros".
2. `a food without a figure says so in My foods until one is typed`: scan and save, see "no fibre figure" on its row, open it, type 8, save, and the text is gone.
3. `Settings takes a fibre target`: the box is empty with a placeholder from 25 up; save 40; Today's row ends "/ 40 g" and the Goal screen's card says "fibre 40 g"; clear it again.

In `macros.spec.ts` the Oats line becomes "350 kcal logged without macros or fibre". In `eat-out.spec.ts` the scaling note takes its new words.

- [ ] **Step 2: Run the three changed specs, then everything**

Run: `npx playwright test e2e/fibre.spec.ts e2e/macros.spec.ts e2e/eat-out.spec.ts`
Expected: PASS.

Then, in parallel where they do not share a port: `npx vitest run --maxWorkers=4`, `npx tsc --noEmit`, `npm run lint`; then the full `npx playwright test`; then the PWA suite and `npx next build` as `package.json` has them.
Expected: all pass. The build may not touch a real database.

- [ ] **Step 3: Check the changed AI requests and menus live, once**

A script in the scratchpad, not in the repo, using the key in `.env.local`. Four AI requests in all, so it stays under 5 a minute:

| Request | Expected |
|---|---|
| `parse`: "150 g grilled chicken breast, 200 g baked beans, 1 slice brown bread, 1 crumbed fish fillet" | chicken 0; beans and bread above 0; fish not 0 |
| `readPhoto`: a label with a fibre row, drawn as an image for this check | the printed figure |
| `resolve`: full cream milk, cheddar, olive oil, rolled oats, no candidates | 0, 0, 0, above 0 |
| the restaurant `check`: "chicken schnitzel and chips" | a figure above 0, and one for the lighter way or null |

And with no AI: `readOfficialMenu` for Burger King and Nando's. Expected, as found on 2026-12-29: 99 Burger King dishes above 0 and the Boerewors Burger not known; all of Nando's 90 dishes with a figure.

If the AI gives 0 for something it should not, change the wording of `FIBRE_RULE` and run that request again.

- [ ] **Step 4: Commit**

```bash
git add -A . && git commit -m "test(fibre): browser tests for typing, gaps and the target"
```

## After release

- The first morning runs fill the saved foods. My foods then shows "no fibre figure" only on foods worth typing in.
- The owner refreshes the saved Burger King and Nando's menus once to give their dishes fibre.
- Phone check for the owner: scan a pack and see its fibre, log a black coffee and see no "at least", and look at Week's Fibre row after two days.
