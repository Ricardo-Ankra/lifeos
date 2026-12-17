# My foods Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner scan cupboard labels into their own foods ahead of time, see and fix every saved food on a My foods list, and have the AI use each food's serving size when they log.

**Architecture:** Two nullable columns (`serving_g`, `serving_name`) on `ingredient`. The label reading gains a serving name. A scan reuses `readPhoto` (one AI call) with a `label` purpose and opens the existing `LabelFood` screen in a new save mode. New pages `/meals/foods` and `/meals/foods/[id]` list, edit and delete foods through a new `src/server/my-foods.ts`. The saved list the AI already receives gains each food's serving, plus one prompt rule.

**Tech Stack:** Next.js 16.5 server actions, React 19.3, Tailwind, Drizzle on Postgres (PGlite in tests), ai 7.1.5 with zod 4, Vitest, Playwright with `LIFEOS_FAKE_AI=1`, pnpm.

**Spec:** docs/superpowers/specs/2026-12-17-lifeos-my-foods-design.md

## Global Constraints

- Work in a worktree: `.worktrees/my-foods` on branch `my-foods`. Other sessions use the main folder and commit to `main` there.
- All commands run from `apps/web`. Unit: `pnpm vitest run <file>`. E2E: `pnpm exec playwright test <spec> e2e/profile-gate.spec.ts`.
- Copy: South African English. No em or en dashes anywhere in copy or comments. Thousands with a comma (`toLocaleString('en-US')`), as in "3,974 kJ".
- A kJ owner never sees kcal on these screens. Energy shown with `EnergyText` / `formatEnergy`; energy messages come from `labelProblem` / `checkLabel` (unit-aware since 104adea).
- `serving_g`: above 0, up to 5,000. `serving_name`: trimmed, up to 40 characters, empty means none. A serving name without serving grams is stored as null.
- A scan is exactly one AI call. Typing and photo logging keep their current call counts.
- Past food log entries are never changed by anything here.
- `gramsPerItem` is the Shop's weight per bought item. Never read or write it for servings.
- Exact copy (use verbatim):
  - Scan not a label: "Couldn't see a nutrition label in that photo. Try again closer to the label."
  - Scan rate limited: "Too many scans in a minute. Wait a moment and try again."
  - Scan AI down: "Couldn't work that out right now. Try again in a moment."
  - Bad upload: "Couldn't use that photo. Try taking it again from the camera."
  - Serving grams: "Enter a serving size above 0, up to 5,000 g."
  - Serving name: "Keep the serving name to 40 characters."
  - Name clash: "You already have a food called <name>."
  - Empty list: "No foods yet. Scan a label, or log food and LifeOS saves what it works out."
  - In use: "Used in <list>. Remove it from that meal first." (one meal) or "... from those meals first." (two or more). List: "A", "A and B", "A, B and C", "A, B, C and N more".
  - Offline: "Needs a connection".
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A kJ owner opens a USDA food and taps Save without changing anything: the source must stay `usda` and the figures must not drift. kJ is rounded to whole numbers on the form, so "changed" needs a tolerance (Task 3 test).
2. A rescan, or a Today log of the same packet, whose reading has no serving must keep the serving already saved (Task 1 test).
3. Renaming "Weet-Bix" to "weet-bix " is the same food and must save; renaming to another food's name (any case or spacing) must give the clash message (Task 3 test).
4. A meal starts using a food between the page load and Delete: the delete must not go through, and the owner gets the in-use message (Task 3 test).
5. A food id from another owner, or a malformed id, in the URL or an action: not found, never a crash or a leak (Task 3 and Task 6 tests).

---

### Task 1: Serving columns and saving a label with its serving

**Files:**
- Modify: `src/db/schema.ts` (ingredient table)
- Create: `drizzle/0007_food_serving.sql` and its `drizzle/meta` snapshot, generated (take the next free number if another migration landed first)
- Modify: `src/server/ingredients.ts`, `src/server/food-log.ts`
- Test: `src/server/ingredients.test.ts`, `src/server/food-log.test.ts`

**Interfaces:**
- Produces:
  - `ingredient.servingG: number | null`, `ingredient.servingName: string | null` (columns `serving_g double precision`, `serving_name text`, both nullable).
  - `export type ServingInput = { servingG: number | null; servingName: string | null }` in `ingredients.ts`.
  - `export function checkServing(s: ServingInput): ServingInput` in `ingredients.ts`: throws `ValidationError` with `servingG` / `servingName` fields using the Global Constraints copy; returns the trimmed name, `''` as null, and a null name when grams are null.
  - `saveLabelFood(db, userId, name, input: LabelInput, serving?: ServingInput): Promise<string>`: when `serving?.servingG` is not null, writes both serving columns; otherwise leaves the stored serving as it is (insert gets nulls).
  - `logLabel` input gains `serving?: ServingInput`, checked with `checkServing` before any write and passed to `saveLabelFood`.

- [ ] **Step 1: Write the failing tests**

In `ingredients.test.ts`:

```ts
it('saveLabelFood keeps the serving it is given', async () => {
  const id = await saveLabelFood(db, userId, 'Weet-Bix', LABEL, { servingG: 45, servingName: ' 2 biscuits ' });
  const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
  expect(row).toMatchObject({ servingG: 45, servingName: '2 biscuits', source: 'label' });
});

it('a later save with no serving keeps the saved serving', async () => {
  await saveLabelFood(db, userId, 'Weet-Bix', LABEL, { servingG: 45, servingName: '2 biscuits' });
  const id = await saveLabelFood(db, userId, 'weet-bix', { ...LABEL, proteinG: 12 }, { servingG: null, servingName: null });
  const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
  expect(row).toMatchObject({ servingG: 45, servingName: '2 biscuits', proteinG: 12 });
});

it('checkServing limits grams and name, and drops a name without grams', () => {
  expect(checkServing({ servingG: null, servingName: '1 bar' })).toEqual({ servingG: null, servingName: null });
  expect(checkServing({ servingG: 40, servingName: '  ' })).toEqual({ servingG: 40, servingName: null });
  expect(() => checkServing({ servingG: 0, servingName: null })).toThrow(ValidationError);
  expect(() => checkServing({ servingG: 5001, servingName: null })).toThrow(ValidationError);
  expect(() => checkServing({ servingG: 40, servingName: 'x'.repeat(41) })).toThrow(ValidationError);
});
```

(`LABEL` is a valid `LabelInput` such as `{ value: 1490, unit: 'kj', proteinG: 11, carbsG: 68, fatG: 2 }`.) Also assert the thrown fields carry the exact Global Constraints copy.

In `food-log.test.ts`: `logLabel` with `serving: { servingG: 45, servingName: '1 cup' }` stores the serving on the saved food; `serving: { servingG: -1, servingName: null }` throws `ValidationError` with `servingG` and writes neither the food nor the entry.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/server/ingredients.test.ts src/server/food-log.test.ts`
Expected: FAIL (`checkServing` not exported; no `servingG` column).

- [ ] **Step 3: Add the columns and generate the migration**

Add `servingG: doublePrecision('serving_g')` and `servingName: text('serving_name')` to `ingredient` after `gramsPerItem`, with a comment that a serving is not a bought item. Run `pnpm db:generate --name food_serving`. The SQL must only `ALTER TABLE "ingredient" ADD COLUMN` twice.

- [ ] **Step 4: Implement `checkServing`, the `saveLabelFood` serving and `logLabel` serving**

`upsertNamed` gains an optional serving: include it in both the insert values and the conflict `set` only when `servingG` is not null.

- [ ] **Step 5: Run the tests and see them pass**

Run: `pnpm vitest run src/server/ingredients.test.ts src/server/food-log.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/db/schema.ts drizzle src/server/ingredients.ts src/server/food-log.ts src/server/ingredients.test.ts src/server/food-log.test.ts
git commit -m "feat(foods): save a serving size with a label food"
```

---

### Task 2: The AI reads a serving name and is told each food's serving

**Files:**
- Modify: `src/server/meal-ai.ts`, `src/server/meal-ai-fake.ts`, `src/server/ingredients.ts` (`listSavedRefs`), `src/server/photo.ts`
- Test: `src/server/meal-ai.test.ts`, `src/server/photo.test.ts`, `src/server/ingredients.test.ts`

**Interfaces:**
- Consumes: Task 1 columns.
- Produces:
  - `LabelReading.servingName: string | null`; the photo schema's `label` object gains `servingName: z.string().nullable()`.
  - `SavedRef = { id: string; name: string; state: IngredientState; servingG?: number | null; servingName?: string | null }`. `listSavedRefs` selects both.
  - `export type PhotoPurpose = 'log' | 'label'`. `MealAi.readPhoto(photo, note, saved, purpose?: PhotoPurpose)`; default `'log'`.
  - `photoNotePrompt(note, saved, purpose = 'log')`: for `'label'` it adds a line saying the person is scanning a nutrition label to save, and that the kind is "none" when no nutrition information table is visible.
  - `LabelDraft` gains `servingName: string | null`. `workOutPhoto` fills it: trimmed, cut to 40 characters, `''` as null, and null whenever the draft's `servingG` is not a positive number.
  - `export function labelDraft(r: LabelReading): LabelDraft` in `photo.ts` (the label branch of `workOutPhoto`, extracted for Task 4).
  - `export function isAiBusy(err: unknown): boolean` in `meal-ai.ts`: true when `err` is a `MealAiUnavailableError` whose `cause`, or the cause's `cause`, has `statusCode === 429`.
  - Fake: `TEST_LABEL` gains `servingName: '1 bowl'`; the per-serving variant has `servingName: null`; `readPhoto` with purpose `'label'` returns `{ kind: 'label', label: TEST_LABEL }` unless the note says "nothing".

- [ ] **Step 1: Write the failing tests**

In `meal-ai.test.ts`:

```ts
it('the saved list carries each serving', () => {
  const prompt = parsePrompt('2 weet-bix', [
    { id: 'a', name: 'Weet-Bix', state: 'na', servingG: 45, servingName: '2 biscuits' },
    { id: 'b', name: 'Jungle Oats', state: 'na', servingG: 40, servingName: null },
    { id: 'c', name: 'Rice', state: 'cooked' },
  ]);
  expect(prompt).toContain('- id a: Weet-Bix (na), serving 45 g (2 biscuits)');
  expect(prompt).toContain('- id b: Jungle Oats (na), serving 40 g');
  expect(prompt).toContain('- id c: Rice (cooked)\n');
});

it('the typed, recipe and photo prompts say to use a saved serving', () => {
  for (const p of [EATEN_SYSTEM_PROMPT, PARSE_SYSTEM_PROMPT, PHOTO_SYSTEM_PROMPT]) {
    expect(p).toMatch(/serving/);
    expect(p).toMatch(/22\.5 g/);
  }
});

it('a label scan tells the AI it is a label scan', () => {
  expect(photoNotePrompt(null, [], 'label')).toMatch(/scanning a nutrition label/);
  expect(photoNotePrompt(null, [], 'log')).not.toMatch(/scanning a nutrition label/);
});
```

Also: the gateway `readPhoto` returns `servingName` from the model's JSON; `isAiBusy` is true for a `MealAiUnavailableError` with a 429 `APICallError` cause (import from `'ai'`) and false for a 503 one; the fake returns `TEST_LABEL` for purpose `'label'` with a null note. Update existing literal `label` expectations to include `servingName`.

In `photo.test.ts`: `workOutPhoto` passes `servingName` through trimmed; a 41+ character name is cut to 40; a reading with `servingG: null` gives `servingName: null`.

In `ingredients.test.ts`: `listSavedRefs` returns `servingG` and `servingName`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/server/meal-ai.test.ts src/server/photo.test.ts src/server/ingredients.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `formatSaved`: append `, serving <g> g` when `servingG` is a positive number (grams rounded to 1 decimal, no trailing ".0"), then ` (<servingName>)` when there is a name.
- Add one rule, written once and included in `EATEN_RULES` (so typed and photo meals get it) and in `PARSE_SYSTEM_PROMPT`. Its meaning, wording left to you: when the amount is given in servings or pieces of a saved ingredient that lists a serving, work "grams" out from that serving (2 servings of a 45 g serving is 90 g; with a serving of 45 g (2 biscuits), one biscuit is 22.5 g); an amount written in grams always wins.
- Photo prompt: one line for `"servingName"`: what one serving is called on the pack in a few words, such as "2 biscuits" or "1 bar", or null.

- [ ] **Step 4: Run them and see them pass**

Run: `pnpm vitest run src/server/meal-ai.test.ts src/server/photo.test.ts src/server/ingredients.test.ts src/server/recipes.test.ts`
Expected: PASS (`recipes.test.ts` has a `readPhoto` stub; keep it compiling).

- [ ] **Step 5: Commit**

```bash
git add src/server
git commit -m "feat(foods): read a serving name and tell the AI each food's serving"
```

---

### Task 3: My foods on the server: list, edit, delete

**Files:**
- Create: `src/server/my-foods.ts`
- Test: `src/server/my-foods.test.ts`

**Interfaces:**
- Consumes: `checkLabel`, `checkServing`, `findByName`, `per100gOf`, `ServingInput`, `LabelInput` from `ingredients.ts`; `checkId` from `schemas.ts`.
- Produces:
  - `export type FoodView = { id: string; name: string; state: IngredientState; source: NutritionSource; per100g: Per100g; servingG: number | null; servingName: string | null }`
  - `listFoods(db, userId): Promise<FoodView[]>`: every ingredient of the owner, ordered by `normName`.
  - `getFood(db, userId, id): Promise<FoodView>`: `NotFoundError('Food')` for a missing or foreign id; `checkId` first (a malformed id gives `ValidationError`, as elsewhere).
  - `export type FoodEdit = { name: string; label: LabelInput; serving: ServingInput }`
  - `updateFood(db, userId, id, edit): Promise<void>`
  - `foodUsedIn(db, userId, id): Promise<string[]>`: names of the owner's meals with a line on this food, A to Z, each once.
  - `usedInMessage(names: string[]): string` (copy in Global Constraints).
  - `deleteFood(db, userId, id): Promise<void>`

Rules for `updateFood`:
- Name trimmed, 1 to 200 characters, else `ValidationError({ name: 'Enter a name.' })`.
- `checkLabel(edit.label)` and `checkServing(edit.serving)`; collect their fields into one `ValidationError`.
- Clash: another row of this owner with the same `normName` and the same `state` gives `ValidationError({ name: 'You already have a food called <trimmed name>.' })`. The same row under a new case or spacing is not a clash.
- Figures count as changed when kcal differs from the stored value by more than 0.5, or any macro by more than 0.051 g. Changed: write the new per 100 g, `source: 'label'`, `kind: 'packaged'`, `usdaFdcId: null`. Unchanged: leave figures, source, kind and USDA id alone.
- Always write name, `normName`, both serving columns (an edit replaces the serving, clearing it when empty) and `updatedAt`.

Rules for `deleteFood`: one `DELETE ... WHERE id AND userId AND NOT EXISTS (recipe line on it)` (the pattern in `deleteIfUnused`). Nothing deleted: if the food exists, throw `ValidationError({ form: usedInMessage(await foodUsedIn(...)) })`; otherwise `NotFoundError('Food')`. Shop links and shop marks cascade with the food, which is intended.

- [ ] **Step 1: Write the failing tests**

```ts
it('lists every food of the owner only, A to Z', ...);              // two owners, three foods
it('a kJ owner saving unchanged figures keeps a USDA food as USDA', async () => {
  const id = await usdaFood('Rice', { kcal: 130, proteinG: 2.7, carbsG: 28.2, fatG: 0.3 });
  await updateFood(db, userId, id, {
    name: 'Rice',
    label: { value: 544, unit: 'kj', proteinG: 2.7, carbsG: 28.2, fatG: 0.3 },  // 130 kcal as the form shows it
    serving: { servingG: null, servingName: null },
  });
  expect(await getFood(db, userId, id)).toMatchObject({ source: 'usda', per100g: { kcal: 130 } });
});
it('changed figures become label figures', ...);                    // source 'label', kind 'packaged', usdaFdcId null
it('a new case or spacing of the same name saves', ...);            // 'Weet-Bix' -> 'weet-bix '
it('another food\'s name is a clash', async () => {
  await expect(updateFood(db, userId, oatsId, edit('Weet-Bix'))).rejects.toMatchObject({
    fields: { name: 'You already have a food called Weet-Bix.' },
  });
});
it('an edit replaces the serving and can clear it', ...);
it('a food in a meal is not deleted, and the meals are named', async () => {
  // two meals use it
  await expect(deleteFood(db, userId, id)).rejects.toMatchObject({
    fields: { form: 'Used in Muesli bowl and Overnight oats. Remove it from those meals first.' },
  });
});
it('a food only in log entries is deleted, and the entries keep their totals', ...);
it('another owner\'s food or a malformed id is not found', ...);    // getFood, updateFood, deleteFood
it('usedInMessage lists up to three meals', () => {
  expect(usedInMessage(['A'])).toBe('Used in A. Remove it from that meal first.');
  expect(usedInMessage(['A', 'B', 'C', 'D', 'E'])).toBe('Used in A, B, C and 2 more. Remove it from those meals first.');
});
it('editing a food changes a meal that uses it', ...);              // getRecipe perPortion changes
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/server/my-foods.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `src/server/my-foods.ts`**

- [ ] **Step 4: Run them and see them pass**

Run: `pnpm vitest run src/server/my-foods.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/my-foods.ts src/server/my-foods.test.ts
git commit -m "feat(foods): list, edit and delete saved foods"
```

---

### Task 4: Scanning a label on the server, and the My foods actions

**Files:**
- Modify: `src/server/photo.ts`
- Create: `src/app/(app)/photo-form.ts`, `src/app/(app)/meals/foods/actions.ts`
- Modify: `src/app/(app)/today/actions.ts` (use the shared photo reader)
- Test: `src/server/photo.test.ts`, `src/app/(app)/meals/foods/actions.test.ts` (follow `today/actions.test.ts` for mocking `requireOwner` and the db)

**Interfaces:**
- Consumes: Task 2 `labelDraft`, `PhotoPurpose`, `isAiBusy`; Task 1 `saveLabelFood`, `ServingInput`; Task 3 `updateFood`, `deleteFood`.
- Produces:
  - `photo.ts`: `export class NotALabelError extends Error`; `readLabel(db, userId, photo: Photo, services): Promise<LabelDraft>`: the same photo checks as `workOutPhoto` (extract a shared `checkPhoto(photo)`), then one `readPhoto(photo, null, refs, 'label')`; a `meal` or `none` reading throws `NotALabelError`.
  - `photo-form.ts`: `export async function photoFromForm(form: FormData): Promise<Photo | null>` (null for a missing blob or a type outside the three), used by `workOutPhotoAction` and `scanLabelAction`.
  - `meals/foods/actions.ts` (`'use server'`):
    - `scanLabelAction(form: FormData): Promise<{ label: LabelDraft } | { error: string }>`. Errors: bad upload, `NotALabelError`, `isAiBusy`, other `MealAiUnavailableError`, `ValidationError` (first field), anything else logged with `logUnexpected` and given the AI-down copy.
    - `saveScannedFoodAction(input: { name: string; label: LabelInput; serving: ServingInput }): Promise<{ id: string } | { errors: Record<string, string> }>`: `checkServing`, then `saveLabelFood(..., serving)`; `revalidateScreens()` on success.
    - `updateFoodAction(previous: EntryState, form: FormData): Promise<EntryState>`: fields `id, name, value, proteinG, carbsG, fatG, servingG, servingName`; the energy unit comes from the profile, as `foodInput` does on Today; blank serving grams is null. Success: `revalidateScreens()` then `redirect('/meals/foods?saved=<id>')`. `NotFoundError` or a malformed id: `notFound()`.
    - `deleteFoodAction(previous: EntryState, form: FormData): Promise<EntryState>`: success `revalidateScreens()` then `redirect('/meals/foods')`; `ValidationError` returns its fields (the in-use message under `form`).

- [ ] **Step 1: Write the failing tests**

`photo.test.ts`:

```ts
it('readLabel gives the label draft with its serving', async () => {
  const draft = await readLabel(db, userId, photo, servicesReturning({ kind: 'label', label: READING }));
  expect(draft).toMatchObject({ name: 'Weet-Bix', servingG: 45, servingName: '2 biscuits' });
});
it('readLabel sends the label purpose and no note', ...);           // spy on readPhoto args: (photo, null, refs, 'label')
it('a meal or nothing is not a label', async () => {
  for (const reading of [{ kind: 'meal', lines: [LINE] }, { kind: 'none' }]) {
    await expect(readLabel(db, userId, photo, servicesReturning(reading))).rejects.toBeInstanceOf(NotALabelError);
  }
});
it('readLabel refuses an empty or oversized photo before any AI call', ...);
```

`actions.test.ts`: `scanLabelAction` maps a 429 cause to "Too many scans in a minute. Wait a moment and try again.", a 503 to "Couldn't work that out right now. Try again in a moment.", `NotALabelError` to "Couldn't see a nutrition label in that photo. Try again closer to the label.", a PDF blob to the bad-upload copy without calling the AI; `saveScannedFoodAction` returns `{ id }` and stores the serving, and returns `{ errors: { servingG } }` for 0 g; `deleteFoodAction` returns the in-use message for a food in a meal.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/server/photo.test.ts "src/app/(app)/meals/foods/actions.test.ts" "src/app/(app)/today/actions.test.ts"`
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run them and see them pass**

Same command. Expected: PASS, with `today/actions.test.ts` still green after the `photoFromForm` refactor.

- [ ] **Step 5: Commit**

```bash
git add src/server/photo.ts src/server/photo.test.ts "src/app/(app)"
git commit -m "feat(foods): scan a label to save, and the My foods actions"
```

---

### Task 5: The label screen's save mode, and Today saving the serving

**Files:**
- Modify: `src/components/label-food.tsx`, `src/components/typed-food.tsx`
- Create: `src/components/scan-label.tsx`

**Interfaces:**
- Consumes: Task 4 actions; Task 2 `LabelDraft.servingName`.
- Produces:
  - `LabelFood` props become `{ draft: LabelDraft; unit: EnergyUnit; mode: LogMode | SaveMode }` with `LogMode = { kind: 'log'; day: string; onDone(): void; onChange(): void }` and `SaveMode = { kind: 'save'; onSaved(id: string): void; onCancel(): void }`.
  - Log mode is today's screen, and its `logLabelAction` call now also sends `serving: { servingG: <draft.servingG when positive, else null>, servingName: draft.servingName }`.
  - Save mode keeps the name, the per 100 g line, **Change figures** and the check message exactly as log mode, hides servings, grams and total, and adds **Serving size (g)** (`name="servingG"`, number) and **Serving name** (`name="servingName"`, `maxLength={40}`), filled from the draft (blank when null). Buttons: **Cancel** (secondary) and **Save** (primary, disabled while pending, while the figures fail `labelProblem`, or with a blank name). Save calls `saveScannedFoodAction`; errors show under their fields (and `form` above the buttons), success calls `onSaved(id)`.
  - `ScanLabel({ unit }: { unit: EnergyUnit })` client component: a **Scan a label** button over a hidden `<input type="file" accept="image/*" aria-label="Photo of a nutrition label">`, the same pick handling as `typed-food.tsx` (`shrinkPhoto`, the input reset after each pick, the "reading" flag set outside the transition, `attempt`). The button reads "Reading the label" while it works and is disabled offline with "Needs a connection" under it. An error shows in a `role="alert"` line. A label opens `LabelFood` in save mode in place of the button; `onSaved(id)` does `router.push('/meals/foods?saved=' + id)` and closes it; Cancel closes it.

No unit tests here (the component tests run in node); Task 6's e2e covers both modes. Run the type check and lint, and the existing photo e2e for log mode.

- [ ] **Step 1: Implement save mode and the Today serving**
- [ ] **Step 2: Implement `ScanLabel`**
- [ ] **Step 3: Check**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm exec playwright test e2e/photo.spec.ts e2e/profile-gate.spec.ts`
Expected: exit 0, lint clean, the 14 photo tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components
git commit -m "feat(foods): label screen save mode and the Scan a label button"
```

---

### Task 6: The My foods pages and their e2e

**Files:**
- Modify: `src/app/(app)/meals/page.tsx` (the **My foods** link)
- Create: `src/app/(app)/meals/foods/page.tsx`, `src/app/(app)/meals/foods/[id]/page.tsx`, `src/components/foods/food-form.tsx` (client)
- Create: `e2e/my-foods.spec.ts`

**Interfaces:**
- Consumes: Task 3 `listFoods`, `getFood`, `foodUsedIn`, `usedInMessage`; Task 4 `updateFoodAction`, `deleteFoodAction`; Task 5 `ScanLabel`; `labelStart` from `components/meals/line-list.tsx` for the form's starting figures.
- Produces:
  - Meals header: a **My foods** link (`secondaryButton` style) to `/meals/foods` beside **New meal**.
  - `/meals/foods` (`searchParams: { q?, saved? }`): back link to Meals; `h1` "My foods"; `ScanLabel`; a `role="search"` form (`aria-label="Search foods"`, input `name="q"`, `aria-label="Search foods"`) always shown; when `saved` is the id of one of the owner's foods, a `role="status"` line "Saved <name>." and a "Just saved" panel holding that food's row; a list (`aria-label="Foods"`) of every food, filtered by `q` on the name (case ignored). Row: name, then " (raw)" or " (cooked)" when the state is not `na`; `EnergyText` per 100 g; badge "label" for source `label` or `product`, "estimate" for `estimate`, none for `usda` (badge style as the Meals "estimate" badge); a second line "per 100 g", plus " · serving 45 g" or " · serving 2 biscuits, 45 g". Each row links to `/meals/foods/<id>`. Empty list copy and "No food matches “<q>”." as on Meals. `BottomTabs` shows Meals active.
  - `/meals/foods/[id]`: `notFound()` for `NotFoundError` or `ValidationError` from `getFood`; back link to My foods; `h1` the food's name; the state as text when not `na`; `FoodForm` with Name, Energy per 100 g (kJ or kcal), Protein (g), Carbs (g), Fat (g), Serving size (g), Serving name, and **Save**, posting to `updateFoodAction` through `useActionState`, errors under each field; below it either the in-use message (from `foodUsedIn` + `usedInMessage`) in place of a delete button, or a **Delete food** button posting to `deleteFoodAction` (follow the confirm pattern `RecipeActions` uses for deleting a meal).

- [ ] **Step 1: Write the failing e2e**

`e2e/my-foods.spec.ts` (storage state and `setProfile` as in `photo.spec.ts`; the fake returns `TEST_LABEL` for a scan):

```ts
test('scans a label into My foods with its serving', async ({ page }) => {
  await setProfile(page);
  await page.goto('/meals');
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByLabel('Photo of a nutrition label').setInputFiles(jpeg);
  const label = page.getByRole('region', { name: 'Label' });
  await expect(label.getByLabel('Serving size (g)')).toHaveValue('45');
  await expect(label.getByLabel('Serving name')).toHaveValue('1 bowl');
  await expect(label.getByLabel('Servings')).toHaveCount(0);
  await label.getByLabel('Name').fill('Cupboard muesli');
  await label.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved Cupboard muesli.');
  const row = page.getByRole('list', { name: 'Foods' }).getByRole('link', { name: /Cupboard muesli/ });
  await expect(row).toContainText('label');
  await expect(row).toContainText('serving 1 bowl, 45 g');
});

test('changes a food and deletes it', ...);        // open Cupboard muesli, serving 50, Save, list shows "serving 1 bowl, 50 g"; Delete food; gone
test('a saved serving is used when typed', ...);   // type "2 bowls Cupboard muesli" on Today: the line is the saved food at 90 g (fake parse rules permitting; otherwise assert the saved food is matched)
test('a kJ owner sees kJ on My foods', ...);       // setProfile(page, 'kJ'): list row and food page in kJ, no "kcal" text in the list
test('search filters the list', ...);
```

Clean up every food and entry a test creates, so the shared e2e database stays as other specs expect. If the fake's parse cannot express "2 bowls", assert only that the typed line matches the saved food and note it in the report; the serving maths is pinned by Task 2's prompt tests and the owner's live check.

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm exec playwright test e2e/my-foods.spec.ts e2e/profile-gate.spec.ts`
Expected: FAIL (no My foods link).

- [ ] **Step 3: Implement the link, the two pages and `FoodForm`**

- [ ] **Step 4: Run it and see it pass, then the full suites**

Run: `pnpm exec playwright test e2e/my-foods.spec.ts e2e/profile-gate.spec.ts`, then `pnpm vitest run`, `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm exec playwright test`.
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/meals" src/components/foods e2e/my-foods.spec.ts
git commit -m "feat(foods): My foods list and food page"
```

---

### Task 7: Live check (owner)

Not for a subagent. After the merge and deploy, the owner, on the phone:

- [ ] Scan three cupboard packets about 15 s apart: a cereal (serving in biscuits or a cup), a yoghurt (low energy, kJ), and a bar. Check each figure and serving against the packet.
- [ ] Scan a plate of food from My foods: it should say it couldn't see a nutrition label.
- [ ] On Today, type "2 <cereal name>" and "1 <bar name>": the grams should match the saved servings.
- [ ] Open one USDA food from a meal and Save without changes: it should stay unmarked (not "label").
