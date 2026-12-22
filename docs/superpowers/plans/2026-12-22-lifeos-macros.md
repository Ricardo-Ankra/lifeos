# Macro Tracking and Meal Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show protein, fat and carbs against target on Today and the Week tab, and suggest up to three meals with portions that fit what is left today, from saved food first and from the AI on request, optionally in place of a planned meal.

**Architecture:** Pure domain modules do the counting (`src/domain/macros.ts`) and the portion search (`src/domain/suggest.ts`). The week loader (`src/server/week.ts`) already returns the day targets as `macros`; it gains per-day macros eaten. Suggestions are server actions on Today that build cards from My foods and saved meals; "Ask AI" adds one new `MealAi.suggest` call and reuses `workOutLines`. Logging runs in one transaction with `replacePlanItems`, and a matching restore makes Undo exact.

**Tech Stack:** Next.js 16 (app router, server actions), React 19, TypeScript, Drizzle on Postgres (PGlite in tests), Vitest, Playwright, AI SDK 7 via AI Gateway.

**Spec:** `docs/superpowers/specs/2026-12-22-lifeos-macros-design.md`

All paths below are relative to `apps/web/` unless they start with `docs/`. Run commands from `apps/web/`.

## Global Constraints

- No database migration. The other session's branch `edit-meal-amounts` adds migration 0008; adding another would clash.
- Every energy figure on screen goes through `EnergyText` or `formatEnergy` with the owner's `energyUnit` (kJ owners see kJ).
- Day targets are `WeekResult.macros` from `loadWeekForecast` (Settings figure, else `defaultMacros(currentWeight, forecast.dailyTarget.intake)`). Do not compute targets anywhere else.
- Macros eaten follow the forecast's counting rules exactly (spec 5.2); the shared rule is `slotHasPassed` (Task 1).
- On target: protein at least 90% of target; fat and carbs within 15% either side.
- Suggestion priority: protein first, then calories never over the ceiling, then fat and carbs.
- Kcal ceiling = Today's room figure, `dayOutlook(forecast, todayIndex).room` (uncapped), plus the "instead of" meal's kcal when one is chosen.
- Saved-food suggestions make no AI call. One press of "Ask AI for something else" makes at most two AI calls (`suggest`, plus at most one `resolve` inside a single `workOutLines` call).
- An AI idea that is not logged leaves no new row in `ingredient` (My foods).
- Amounts: 5 g steps between 20 g and 400 g, or half servings from 0.5 to 3 when the food has `servingG`; saved meals 0.5 to 2 portions in quarter steps; mostly-fat foods (fat at least 80 g per 100 g) never alone and at most 15 g in a mix.
- Saved-food search answers within 500 ms for 100 foods and 30 meals.
- Copy uses South African English and the app's curly apostrophe (’). No em or en dashes in copy.

## Review Focus

1. Owner with no My foods and no saved meals presses Suggest: expect "None of your saved food fits what’s left." and the Ask AI button, not an empty panel or an error. Test in Task 6.
2. The 00:00 to 04:00 window (the log day is still yesterday): every slot counts as passed for macros, and a suggestion logs to the log day. Test in Task 1.
3. Log this pressed twice for the same "instead of" meal (double tap or two devices): the second log is refused with `PLAN_CHANGED`, not logged twice. Test in Task 7.
4. A saved meal or food with 0 kcal (water, black coffee) or a meal with lines needing fixing: left out of suggestions, no division by zero. Test in Task 5 and Task 6.
5. The saved meal behind a card is deleted before Log this: a short "That meal is gone." message, nothing logged, the planned meal untouched. Test in Task 7.

---

### Task 1: Macros eaten per day (domain)

**Files:**
- Modify: `src/domain/forecast.ts` (extract the slot rule used inside `computeWeekForecast`)
- Create: `src/domain/macros.ts`
- Test: `src/domain/macros.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // forecast.ts
  export function slotHasPassed(slot: Slot, now: Date): boolean;
  // macros.ts
  export type Macros = { proteinG: number; fatG: number; carbsG: number };
  export type MacroKey = keyof Macros;
  export const MACRO_KEYS: MacroKey[]; // ['proteinG', 'fatG', 'carbsG']
  export type MacroFood = { kcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null };
  export type MacroPlanned = { slot: Slot; skipped: boolean; nutrition: Nutrition };
  export type MacroDayInput = { day: Day; food: MacroFood[]; planned: MacroPlanned[] };
  export type DayMacros = {
    day: Day; status: 'past' | 'today' | 'future';
    eaten: Macros; committed: Macros; kcalWithoutMacros: number; hasEntries: boolean;
  };
  export function computeDayMacros(days: MacroDayInput[], now: Date): DayMacros[];
  export function onTarget(key: MacroKey, eaten: number, target: number): boolean;
  export type WeekMacroSummary = {
    counted: Day[]; empty: Day[];
    rows: { key: MacroKey; average: number; target: number; onTargetDays: number }[];
  };
  export function weekMacroSummary(days: DayMacros[], target: Macros): WeekMacroSummary;
  ```

Rules:
- `slotHasPassed`: true when the calendar day is past the log day (`localDay(now) !== logDayFor(now)`), else `SLOT_TIMES[slot] !== null && SLOT_TIMES[slot] <= localMinutes(now)`. `computeWeekForecast` must call it instead of its inline filter, with no change in behaviour (existing forecast tests stay green).
- Status by comparing `day` with `logDayFor(now)`.
- A food row adds to the macros only when all three macros are non-null; otherwise its `kcal` adds to `kcalWithoutMacros`.
- `eaten`: past and future days = food plus every planned meal with `skipped === false`; today = food plus non-skipped planned meals where `slotHasPassed`.
- `committed`: food plus every non-skipped planned meal, any status.
- `hasEntries`: any food row or any non-skipped planned meal.
- `weekMacroSummary`: `counted` = past and today days with `hasEntries`; `empty` = past and today days without; averages are over `counted` using `eaten`; `onTargetDays` counts `counted` days where `onTarget` holds.

- [ ] **Step 1: Write the failing tests** in `src/domain/macros.test.ts`, using the week of Monday 14 Dec 2026 and `NOW = new Date('2026-12-15T08:00:00Z')` (Tuesday 10:00 Johannesburg):
  - `counts today's planned meals only once their slot time has passed`: Tuesday with food `{kcal:300, proteinG:20, carbsG:30, fatG:10}`, planned breakfast (30 g protein) and dinner (40 g protein): `eaten.proteinG === 50`, `committed.proteinG === 90`.
  - `counts unconfirmed planned meals on past days and skips skipped ones`: Monday planned lunch 35 g protein plus a skipped dinner 40 g: `eaten.proteinG === 35`.
  - `keeps entries without macros apart`: food `{kcal:320, proteinG:null, carbsG:null, fatG:null}` gives `kcalWithoutMacros === 320` and `eaten.proteinG === 0`; a row with only `fatG` null also counts as without macros.
  - `counts every slot as passed between midnight and 04:00`: `now = new Date('2026-12-15T23:30:00Z')` (Wednesday 01:30, log day Tuesday): Tuesday's planned dinner and snack count in `eaten`.
  - `onTarget applies 90% for protein and 15% either side for fat and carbs`: `onTarget('proteinG', 158.4, 176) === true`, `onTarget('proteinG', 158, 176) === false`, `onTarget('proteinG', 300, 176) === true`, `onTarget('fatG', 80.5, 70) === true`, `onTarget('fatG', 81, 70) === false`, `onTarget('carbsG', 161, 190) === false`.
  - `summarises the week so far over days with entries`: Mon (protein 150), Tue today (protein 170), Wed future: `counted` is Mon and Tue, protein `average === 160`, `onTargetDays` with target 176 is 1; a Monday with nothing gives `empty: ['2026-12-14']`.
- [ ] **Step 2: Run** `npx vitest run src/domain/macros.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `slotHasPassed` in `forecast.ts` and use it in `computeWeekForecast`; implement `macros.ts` with the signatures above.
- [ ] **Step 4: Run** `npx vitest run src/domain`. Expected: PASS, including the unchanged `forecast.test.ts`.
- [ ] **Step 5: Commit** `feat(macros): count macros eaten per day with the forecast's rules`.

### Task 2: Week loader returns macros per day

**Files:**
- Modify: `src/server/plan.ts` (`ownerPlannedForForecast`)
- Modify: `src/server/week.ts` (`build`, `WeekResult`, `loadWeekForecast`)
- Test: `src/server/week.test.ts`

**Interfaces:**
- Consumes: `computeDayMacros`, `DayMacros` (Task 1).
- Produces:
  - `ownerPlannedForForecast(...)` items gain `nutrition: Nutrition` (`times(perPortion, owner.factor)`); `kcal` stays and equals `nutrition.kcal`.
  - `WeekResult` (status `'ok'`) gains `macroDays: DayMacros[]` (seven days, Monday first), passed through by `loadWeekForecast`.

- [ ] **Step 1: Write the failing test** `returns macros eaten per day alongside the forecast` in `week.test.ts`: a complete profile, a food entry on Monday with 30 g protein, a typed-kcal entry (no macros) of 200 kcal, and a planned Tuesday dinner from `addTestRecipe` (10 g protein per portion). With `NOW` Tuesday 10:00: `macroDays[0].eaten.proteinG === 30`, `macroDays[0].kcalWithoutMacros === 200`, `macroDays[1].eaten.proteinG === 0`, `macroDays[1].committed.proteinG === 10`.
- [ ] **Step 2: Run** `npx vitest run src/server/week.test.ts`. Expected: FAIL (`macroDays` undefined).
- [ ] **Step 3: Implement.** Select `proteinG`, `carbsG`, `fatG` in the existing `food` query in `build`, add `nutrition` to `ownerPlannedForForecast`, call `computeDayMacros` with the same days, return `macroDays`.
- [ ] **Step 4: Run** `npx vitest run src/server`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(macros): load macros per day with the week forecast`.

### Task 3: Macros panel on Today

**Files:**
- Create: `src/components/macro-text.ts`, `src/components/macro-text.test.ts`
- Create: `src/components/macro-panel.tsx`
- Modify: `src/app/(app)/today/page.tsx`
- Test: `e2e/macros.spec.ts`

**Interfaces:**
- Consumes: `WeekResult.macros`, `WeekResult.macroDays` (Task 2), `Macros`, `MACRO_KEYS` (Task 1).
- Produces:
  ```ts
  // macro-text.ts
  export const MACRO_LABELS: Record<MacroKey, string>; // Protein, Fat, Carbs
  export function macroRow(key: MacroKey, eaten: number, target: number):
    { label: string; figure: string; end: string; over: boolean; overIsBad: boolean; fill: number };
  // macro-panel.tsx
  export function MacroPanel(props: {
    eaten: Macros; target: Macros; kcalWithoutMacros: number; unit: EnergyUnit; children?: ReactNode;
  }): JSX.Element;
  ```
  `children` is where Task 8 puts the Suggest button and panel.

Copy (spec 5.3): section `aria-label="Macros"`, heading "Macros"; per row `figure` = "112 / 176 g", `end` = "64 g left" or "12 g over" (grams rounded); `overIsBad` is false for protein; `fill` is `eaten / target` capped at 1 (0 when target is 0). The without-macros line reads "<energy> logged without macros" and only shows when `kcalWithoutMacros > 0`. Bars use `role="meter"` with `aria-valuenow`, `aria-valuemin=0`, `aria-valuemax` = target and an `aria-label` such as "Protein 112 of 176 g".

Place `MacroPanel` after the Balance block and week pill and before `QuickAdd`, for today (from `macroDays[todayIndex]`) and for a past day (from `macroDays[dayIndex]`).

- [ ] **Step 1: Write the failing unit tests** in `macro-text.test.ts`: `macroRow('proteinG', 112.4, 176)` gives `figure '112 / 176 g'`, `end '64 g left'`, `over false`; `macroRow('fatG', 82, 70)` gives `end '12 g over'`, `over true`, `overIsBad true`, `fill 1`; `macroRow('proteinG', 190, 176).overIsBad === false`; `macroRow('carbsG', 10, 0).fill === 0`.
- [ ] **Step 2: Run** `npx vitest run src/components/macro-text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `macro-text.ts` and `MacroPanel`, and wire it into the Today page.
- [ ] **Step 4: Write the e2e** `e2e/macros.spec.ts` test `Today shows macros eaten against target and follows a log`: `setProfile(page)`, open `/today`, read the Protein meter's `aria-valuenow` (0), log a typed food through "Work it out" with the fake AI (for example "150 g chicken breast cooked") and check the Protein meter rises and its row ends in "g left"; log a manual kcal entry and check the "logged without macros" line appears. Clean up the entries at the end in a `try/finally`.
- [ ] **Step 5: Run** `npx vitest run src/components` and `npx playwright test e2e/macros.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(today): macros panel with grams left`.

### Task 4: Macros so far on the Week tab

**Files:**
- Create: `src/components/week/week-macros.tsx`
- Modify: `src/components/macro-text.ts` (+ test) for the week lines
- Modify: `src/app/(app)/week/page.tsx` (`WeekPage`, `DayPanel`)
- Test: `e2e/macros.spec.ts`

**Interfaces:**
- Consumes: `weekMacroSummary`, `onTarget` (Task 1); `WeekResult.macros`, `macroDays` (Task 2).
- Produces:
  ```ts
  // macro-text.ts
  export function weekMacroLine(row: WeekMacroSummary['rows'][number], counted: number): { label: string; average: string; onTarget: string };
  export function soFarTitle(counted: Day[]): string;
  export function emptyDaysText(empty: Day[]): string | null;
  // week-macros.tsx
  export function WeekMacros(props: { summary: WeekMacroSummary }): JSX.Element | null;
  ```

Copy (spec 5.4): title "Macros so far (Mon to Thu)" from the first and last counted days with `formatShortWeekday` ("Macros so far (Mon)" for one day); row "avg 158 g a day of 176 g" and "on target 2 of 4 days"; `emptyDaysText` gives "Tue has nothing logged." or "Tue and Wed have nothing logged." (three or more: "Mon, Tue and Wed have nothing logged."). `WeekMacros` returns null when `counted` is empty (a future week). It sits between the copy-last-week button and `WeekDays`. `DayPanel` gains `proteinOnTarget: boolean` (past days only; false for today and future) and shows "Protein on target" with a tick after the P/C/F line when true.

- [ ] **Step 1: Write the failing unit tests** for `soFarTitle(['2026-12-14','2026-12-17']) === 'Macros so far (Mon to Thu)'`, `soFarTitle(['2026-12-14']) === 'Macros so far (Mon)'`, `emptyDaysText(['2026-12-15']) === 'Tue has nothing logged.'`, `emptyDaysText(['2026-12-14','2026-12-15','2026-12-16']) === 'Mon, Tue and Wed have nothing logged.'`, `emptyDaysText([]) === null`, and `weekMacroLine({key:'proteinG', average:158.2, target:176, onTargetDays:2}, 4)` giving `average 'avg 158 g a day of 176 g'`, `onTarget 'on target 2 of 4 days'`.
- [ ] **Step 2: Run** `npx vitest run src/components/macro-text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the helpers, `WeekMacros`, and the Week page wiring.
- [ ] **Step 4: Add the e2e** `Week shows macros so far for this week`: after logging food today, `/week` shows a region named "Macros so far" whose title starts "Macros so far (" and a Protein row containing "on target"; a week four weeks ahead (`/week?start=<monday>`) shows no such region.
- [ ] **Step 5: Run** unit and `npx playwright test e2e/macros.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(week): macros so far for the week`.

### Task 5: Portion search (domain)

**Files:**
- Create: `src/domain/suggest.ts`
- Test: `src/domain/suggest.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Aim = { kcalCeiling: number; proteinG: number; fatG: number; carbsG: number };
  export type FoodOption = {
    id: string; name: string; state: IngredientState; per100g: Per100g;
    servingG: number | null; servingName: string | null;
  };
  export type MealOption = { id: string; name: string; perPortion: Nutrition };
  export type Step = { grams: number; servings: number | null };
  export type Part = { food: FoodOption; grams: number; servings: number | null };
  export type Fit = { parts: Part[]; total: Nutrition; score: number };
  export type Suggestion =
    | { kind: 'meal'; meal: MealOption; portions: number; total: Nutrition; score: number }
    | ({ kind: 'mix' } & Fit);
  export const WEIGHTS: { proteinUnder: number; proteinOver: number; kcalUnder: number; fat: number; carbs: number };
  export function scoreTotal(total: Nutrition, aim: Aim): number;
  export function isMostlyFat(food: FoodOption): boolean;
  export function foodSteps(food: FoodOption): Step[];
  export function stepsAround(food: FoodOption, grams: number): Step[]; // AI: 0.5x to 1.5x
  export function fitParts(aim: Aim, items: { food: FoodOption; steps: Step[] }[]): Fit | null;
  export function suggestMeals(aim: Aim, foods: FoodOption[], meals: MealOption[], limit?: number): Suggestion[];
  ```

Decisions the implementer cannot make alone:
- Starting weights: `{ proteinUnder: 100, proteinOver: 4, kcalUnder: 30, fat: 1, carbs: 1 }`. If the owner's-example test fails, tune only these numbers and leave a comment with the final values.
- `scoreTotal`:
  ```
  if total.kcal > aim.kcalCeiling + 0.5            -> Infinity
  protein (only when aim.proteinG > 0):
    proteinUnder * (max(0, aim.proteinG - total.proteinG) / aim.proteinG)^2
    + proteinOver * (max(0, total.proteinG - aim.proteinG) / aim.proteinG)^2
  kcal:  kcalUnder * ((aim.kcalCeiling - total.kcal) / aim.kcalCeiling)^2
  fat:   fat   * ((total.fatG   - max(0, aim.fatG))   / max(aim.fatG, 10))^2
  carbs: carbs * ((total.carbsG - max(0, aim.carbsG)) / max(aim.carbsG, 20))^2
  ```
- `isMostlyFat`: `per100g.fatG >= 80`. Its steps stop at 15 g, and it is never a one-food mix.
- `foodSteps`: `servingG` set gives servings 0.5, 1, ... 3 (grams = servings × servingG, rounded to 1 g); otherwise 20 g to 400 g in 5 g steps. `stepsAround(food, g)`: 5 g steps from `max(5, round5(0.5g))` to `round5(1.5g)`, with the same 15 g cap for mostly-fat foods.
- `fitParts`: coordinate descent. Start every item at its smallest step; up to 8 rounds, for each item try every step with the others fixed and keep the best score; stop on a round with no change. Return null when the best score is not finite.
- `suggestMeals`: returns `[]` when `aim.kcalCeiling <= 0`. Drops foods and meals with kcal per 100 g (or per portion) at or below 0. Meals: portions 0.5 to 2 in 0.25 steps, best per meal. Mixes: every single food (except mostly-fat), and pairs and triples from a pool of up to 20 foods: the top 8 by protein per kcal, the top 8 by carbs per kcal and the top 4 by fat per kcal, deduplicated. Sort all results by score; take up to `limit` (default 3), skipping a mix whose set of food ids matches one already taken.

- [ ] **Step 1: Write the failing tests.** Fixture foods (per 100 g: kcal / protein / carbs / fat): chicken breast cooked 165/31/0/3.6, basmati rice cooked 130/2.7/28/0.3, broccoli 34/2.8/7/0.4, olive oil 884/0/0/100, cheddar 403/25/1.3/33, egg 143/12.6/0.7/9.5, wholewheat wrap 300/9/50/7 (serving 62 g "1 wrap"), water 0/0/0/0.
  - `meets the owner's example: protein first, under the ceiling, using the room`: aim `{kcalCeiling:400, proteinG:30, fatG:10, carbsG:20}`; best suggestion `total.proteinG` between 27 and 33 and `total.kcal` between 340 and 400.
  - `never goes over the ceiling`: every suggestion for that aim and for `{kcalCeiling:150, proteinG:60, fatG:0, carbsG:0}` has `total.kcal <= ceiling + 0.5`.
  - `never suggests oil alone and caps it at 15 g`: no mix is olive oil alone; any olive oil part has `grams <= 15`.
  - `returns nothing when there is no room`: `suggestMeals({kcalCeiling:0, ...}) ` is `[]`.
  - `drops protein from the score when none is left`: `scoreTotal` with `aim.proteinG = 0` equals the same total scored with protein terms removed (compare two totals differing only in protein: equal scores).
  - `leaves out foods and meals with no energy`: water never appears; a meal with `perPortion.kcal = 0` never appears.
  - `uses whole and half servings for foods with a serving`: any wrap part has `servings` in {0.5, 1, ..., 3} and `grams === Math.round(servings * 62)`.
  - `scales a saved meal in quarter portions`: a meal 300 kcal / 30 g protein per portion with aim `{kcalCeiling:400, proteinG:40, fatG:10, carbsG:20}` comes back with `portions` that is a multiple of 0.25 between 0.5 and 2.
  - `gives distinct suggestions`: no two results share the same set of food ids.
  - `answers within 500 ms for 100 foods and 30 meals`: seeded pseudo-random foods (fixed seed LCG) with `performance.now()` around `suggestMeals`.
- [ ] **Step 2: Run** `npx vitest run src/domain/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `suggest.ts` as decided above.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(suggest): portion search for meals that fit what is left`.

### Task 6: Suggestions from saved food (server)

**Files:**
- Create: `src/server/suggest.ts`, `src/server/suggest.test.ts`
- Modify: `src/server/recipes.ts` (add `listMealOptions`)
- Modify: `src/domain/suggest.ts` (+ test) for `defaultInsteadOf`

**Interfaces:**
- Consumes: `loadWeekForecast` (`forecast`, `macros`, `macroDays`), `dayOutlook`, `loadWeekPlan`, `listFoods`, `suggestMeals`, `slotHasPassed`.
- Produces:
  ```ts
  // recipes.ts
  export async function listMealOptions(db: Db, userId: string): Promise<{ id: string; name: string; perPortion: Nutrition; needsFixing: number }[]>;
  // domain/suggest.ts
  export function defaultInsteadOf(choices: { planItemId: string; slot: Slot }[], now: Date): string | null;
  // server/suggest.ts
  export type InsteadChoice = { planItemId: string; slot: Slot; name: string; nutrition: Nutrition };
  export type SuggestAim = { aim: Aim; instead: InsteadChoice | null; choices: InsteadChoice[] };
  export type SuggestionCard = {
    key: string; title: string; lines: string[]; total: Nutrition;
    ai: boolean; estimateNote: string | null; pick: SuggestionPick;
  };
  export type SuggestOutcome =
    | { status: 'ok'; aim: SuggestAim; cards: SuggestionCard[] }
    | { status: 'no-room'; aim: SuggestAim }
    | { status: 'incomplete' };
  export function insteadChoices(plan: DayPlan): InsteadChoice[];
  export async function loadSuggestAim(db: Db, userId: string, now: Date, insteadOf: string | null): Promise<SuggestAim | null>; // null = incomplete profile
  export async function suggestFromSaved(db: Db, userId: string, now: Date, insteadOf: string | null): Promise<SuggestOutcome>;
  export function cardFor(s: Suggestion, ai: boolean): SuggestionCard;
  ```
  `SuggestionPick` is defined in Task 7's `src/server/suggest-log.ts`; this task creates that file with the type only, so Task 7 can add the functions.
  ```ts
  export type MixLine = {
    ingredientId: string | null; name: string; state: IngredientState; kind: IngredientKind;
    grams: number; per100g: Per100g; source: NutritionSource; usdaFdcId: number | null;
  };
  export type SuggestionPick =
    | { kind: 'meal'; recipeId: string; portions: number }
    | { kind: 'mix'; name: string; lines: MixLine[] };
  ```

Rules:
- `insteadChoices`: today's `DayPlan.items` with `ownerEats && status === 'planned' && owner !== null`; `name` is `recipeName`.
- `defaultInsteadOf`: slots ordered breakfast, lunch, dinner, snack; the first choice whose slot has not passed (snack counts as not passed until the day is over), else the last choice. Null for no choices.
- `loadSuggestAim`: `insteadOf` not null and not among the choices throws `ValidationError({ form: PLAN_CHANGED })`. `aim.kcalCeiling = dayOutlook(forecast, todayIndex).room + (instead?.nutrition.kcal ?? 0)`; each macro = `macros[key] - macroDays[todayIndex].committed[key] + (instead?.nutrition[key] ?? 0)` (may be negative).
- `suggestFromSaved`: `no-room` when `aim.kcalCeiling <= 0`. Foods from `listFoods` (map to `FoodOption`); meals from `listMealOptions` with `needsFixing === 0`. Mix picks carry each food's `ingredientId` and figures; meal picks carry `recipeId` and `portions`.
- `cardFor` copy: meal title = recipe name, one line "1.25 portions" ("1 portion" for 1); mix title = `mixName(names)` (Task 7), lines like "180 g Chicken breast (cooked)" and, for serving foods, "93 g Wholewheat wrap (1.5 servings)", using each food's name as saved and adding "(cooked)" only for `state === 'cooked'`. `key` is stable per card (meal id plus portions, or sorted food ids plus grams).

- [ ] **Step 1: Write the failing tests** in `src/server/suggest.test.ts` (PGlite via `setup()`, `NOW` Tuesday 15 Dec 2026 10:00):
  - `aims at the room and the macros left today`: complete profile with custom targets 176/70/190, a food log of 300 kcal with 20 g protein; `aim.proteinG === 156` and `aim.kcalCeiling` equals the forecast's room.
  - `adds a planned meal back when suggesting instead of it`: a planned dinner (from `addTestRecipe`, 600 kcal, 10 g protein); `loadSuggestAim(..., dinnerId)` has `kcalCeiling` 600 higher and `proteinG` 10 higher than with `null`, and `choices` lists the dinner.
  - `refuses an instead-of meal that is no longer planned`: skip the dinner, then `loadSuggestAim(..., dinnerId)` throws with `PLAN_CHANGED`.
  - `says when there is no room`: food logged above the goal intake gives `status 'no-room'`.
  - `builds cards from My foods and saved meals, leaving out meals that need fixing and empty foods`: two saved foods and one recipe give at least one card; a recipe with an unmatched line and a 0 kcal food never appear.
  - `returns no cards for an owner with no saved food`: `status 'ok'`, `cards` empty.
  - Domain: `defaultInsteadOf` at 10:00 with lunch and dinner choices returns lunch; at 21:00 returns dinner (latest passed); with snack and dinner at 21:00 returns snack.
- [ ] **Step 2: Run** `npx vitest run src/server/suggest.test.ts src/domain/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(suggest): suggestions from saved food with instead-of a planned meal`.

### Task 7: Log a suggestion, and Undo that restores the planned meal

**Files:**
- Modify: `src/server/suggest-log.ts` (from Task 6)
- Modify: `src/server/plan-log.ts` (add `restoreReplacedPlanItem`)
- Modify: `src/server/food-log.ts` (`logRecipe` accepts quarter portions)
- Test: `src/server/suggest-log.test.ts`, `src/server/plan-log.test.ts`, `src/server/food-log.test.ts`

**Interfaces:**
- Consumes: `replacePlanItems`, `logRecipe`, `logTyped`, `createIngredient`, `deleteFoodEntry`, `per100gProblem`.
- Produces:
  ```ts
  // plan-log.ts
  export async function restoreReplacedPlanItem(tx: Db, userId: string, id: string): Promise<void>;
  // suggest-log.ts
  export function mixName(names: string[]): string;
  export async function logSuggestion(
    db: Db, userId: string, input: { pick: SuggestionPick; insteadOf: string | null }, now: Date,
  ): Promise<{ id: string; day: Day; name: string; kcal: number; replaced: string | null }>;
  export async function undoSuggestion(db: Db, userId: string, input: { logId: string; replaced: string | null }): Promise<void>;
  export const MEAL_GONE = 'That meal is gone. Suggest again.';
  ```

Rules:
- `logRecipe`: the portions check becomes "a multiple of 0.05 between 0.1 and 10" (so 1.25 passes); message unchanged.
- `logSuggestion`: one `db.transaction`: `replacePlanItems(tx, userId, insteadOf ? [insteadOf] : [], logDayFor(now))`, then for a meal `logRecipe(tx, ...)` (a `NotFoundError` becomes `ValidationError({ form: MEAL_GONE })`), for a mix: each line with `ingredientId === null` is checked with `per100gProblem` and created with `createIngredient(tx, ...)`, then `logTyped(tx, userId, { text: pick.name, lines }, now)`. Any failure rolls back the replace.
- `restoreReplacedPlanItem`: lock the row `for('update')`; if the owner's `planItemEater` link is missing, insert it; else if `skipped`, set `skipped = false`. This undoes exactly what `replacePlanItems` did (it either skips a sole-owner meal or removes the owner from a shared one).
- `undoSuggestion`: one transaction: delete the entry (a missing entry is fine), then restore `replaced` when given.
- `mixName`: "A", "A and B", "A, B and C".

- [ ] **Step 1: Write the failing tests:**
  - `logs a saved meal in quarter portions`: `logSuggestion` with `{kind:'meal', portions:1.25}` writes one `food_log` row with `recipeId` set and kcal 1.25 × per-portion.
  - `logs a mix as typed food with each food's grams`: two saved foods, row `source 'text'`, name "Chicken breast and Basmati rice", kcal the sum.
  - `replaces the planned meal in the same transaction`: sole-owner dinner becomes skipped; Today's plan shows it as skipped.
  - `refuses a second log instead of the same meal`: the second call throws `PLAN_CHANGED` and leaves one row.
  - `leaves the plan as it was when the meal is gone`: delete the recipe, then `logSuggestion` instead of the dinner throws `MEAL_GONE` and the dinner is still planned.
  - `creates a food for an AI line only when logged`: a mix line with `ingredientId: null` creates exactly one `ingredient` row on log.
  - `undo removes the entry and brings a sole-owner planned meal back`, and `undo puts the owner back on a shared planned meal` (two eaters; after undo the owner link exists and the meal is not skipped).
  - `mixName` cases above.
- [ ] **Step 2: Run** `npx vitest run src/server/suggest-log.test.ts src/server/plan-log.test.ts src/server/food-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/server`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(suggest): log a suggestion in place of a planned meal, with an exact undo`.

### Task 8: Suggest panel on Today

**Files:**
- Create: `src/app/(app)/today/suggest-actions.ts`
- Create: `src/components/suggest-panel.tsx`, `src/components/suggest-text.ts`, `src/components/suggest-text.test.ts`
- Modify: `src/components/logged-note.tsx` (optional `undo` and `extra` props)
- Modify: `src/app/(app)/today/page.tsx` (pass choices and default into `MacroPanel` children, today only)
- Test: `e2e/macros.spec.ts`

**Interfaces:**
- Consumes: `suggestFromSaved`, `loadSuggestAim`, `insteadChoices`, `defaultInsteadOf` (Task 6); `logSuggestion`, `undoSuggestion` (Task 7); `LoggedNote`.
- Produces:
  ```ts
  // suggest-actions.ts ('use server')
  export async function suggestAction(insteadOf: string | null): Promise<SuggestOutcome | { error: string }>;
  export async function logSuggestionAction(input: { pick: SuggestionPick; insteadOf: string | null }):
    Promise<{ entry: LoggedEntry; replaced: string | null } | { error: string }>;
  export async function undoSuggestionAction(input: { logId: string; replaced: string | null }): Promise<{ ok: true } | { error: string }>;
  // suggest-text.ts
  export function aimText(aim: Aim, unit: EnergyUnit): string; // "For 400 kcal · 30 g protein · 10 g fat · 20 g carbs left"
  export function totalsText(total: Nutrition, unit: EnergyUnit): string; // "385 kcal · P 31 g · F 13 g · C 36 g"
  export function insteadLabel(c: InsteadChoice): string; // "Instead of dinner: Beef stir-fry"
  export function insteadNote(c: InsteadChoice): string; // "Instead of dinner."
  // logged-note.tsx: new optional props
  undo?: () => Promise<{ ok: true } | { error: string }>; extra?: string | null;
  // suggest-panel.tsx
  export function SuggestPanel(props: {
    choices: InsteadChoice[]; defaultInstead: string | null; unit: EnergyUnit;
    room: string | null; today: Day; aimKey: string;
  }): JSX.Element;
  ```

Behaviour (spec 5.5 to 5.6):
- A "Suggest a meal" button inside the Macros panel on today only. Pressing it calls `suggestAction(default)` and shows the result in place.
- When `choices` is not empty, a radio group "Suggest for" lists `insteadLabel(c)` for each, plus "On top of what’s planned"; changing it calls `suggestAction` again.
- Header `aimText(aim)`. `no-room` shows "No room left today" and no Ask AI button. `ok` with no cards shows "None of your saved food fits what’s left." Cards show title, lines, `totalsText` and a "Log this" button (disabled while pending).
- Log: `logSuggestionAction`; on success the cards go and `LoggedNote` shows with `undo` = `undoSuggestionAction({logId, replaced})` and `extra` = `insteadNote(choice)` when replaced. Errors show in the panel with the cards kept.
- `aimKey` is a string the page builds from today's `committed` kcal and macros; when it changes (a log anywhere on the page), cards are cleared (a note already showing stays).
- `logged-note.tsx` with no new props behaves exactly as today.
- Offline (the existing `useOnline` hook): the Suggest, Log this and Ask AI buttons are disabled and the panel says "Suggestions need a connection."
- Actions follow `today/actions.ts`: `requireOwner`, `ValidationError` messages back as `{ error }`, `logUnexpected` for anything else, `revalidateScreens()` after log and undo.

- [ ] **Step 1: Write the failing unit tests** for `aimText({kcalCeiling:400, proteinG:30, fatG:10, carbsG:20}, 'kcal') === 'For 400 kcal · 30 g protein · 10 g fat · 20 g carbs left'`, the same in kJ starting with `` `For ${formatEnergy(400, 'kj')}` ``, a negative macro shown as `0 g`, `totalsText` for `{kcal:385.4, proteinG:31.2, fatG:12.6, carbsG:36}` `=== '385 kcal · P 31 g · F 13 g · C 36 g'`, and `insteadLabel` for a dinner.
- [ ] **Step 2: Run** `npx vitest run src/components/suggest-text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the actions, text helpers, `LoggedNote` props and `SuggestPanel`, and wire into Today.
- [ ] **Step 4: Write the e2e** `suggests a meal from saved food, logs it instead of the planned dinner, and Undo brings dinner back`: create a saved meal and two My foods through the UI (or the existing e2e helpers in `meals.spec.ts` and `my-foods.spec.ts`), plan the saved meal for today's dinner on Week, open Today, press "Suggest a meal", check "Instead of dinner:" is selected and the header starts "For ", press the first "Log this", see "Logged" and "Instead of dinner.", check Today's planned list no longer offers dinner as planned, press Undo, see "Removed" and the planned dinner back. A second test: with "On top of what’s planned" chosen the header's kcal figure is lower than with "Instead of". Clean up in `try/finally`.
- [ ] **Step 5: Run** `npx vitest run` and `npx playwright test e2e/macros.spec.ts e2e/today.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(today): suggest a meal from saved food`.

### Task 9: Ask AI for something else

**Files:**
- Modify: `src/server/meal-ai.ts` (interface, prompt, schema, gateway method)
- Modify: `src/server/meal-ai-fake.ts`
- Modify: `src/server/suggest.ts` (add `suggestFromAi`)
- Modify: `src/app/(app)/today/suggest-actions.ts`, `src/components/suggest-panel.tsx`
- Test: `src/server/meal-ai.test.ts`, `src/server/suggest.test.ts`, `e2e/macros.spec.ts`

**Interfaces:**
- Consumes: `workOutLines`, `listSavedRefs`, `getIngredients`, `deleteIfUnused`, `fitParts`, `stepsAround`, `cardFor`, `estimateNote`.
- Produces:
  ```ts
  // meal-ai.ts
  export type MealIdea = { name: string; lines: ParsedLine[] };
  // MealAi gains:
  suggest(aim: Aim, saved: SavedRef[]): Promise<MealIdea[]>;
  export const SUGGEST_SYSTEM_PROMPT: string;
  export function suggestPrompt(aim: Aim, saved: SavedRef[]): string;
  // suggest.ts
  export async function suggestFromAi(db: Db, userId: string, now: Date, insteadOf: string | null, services: MealServices): Promise<SuggestOutcome>;
  // suggest-actions.ts
  export async function suggestAiAction(insteadOf: string | null): Promise<SuggestOutcome | { error: string }>;
  ```

Rules:
- Prompt asks for up to three simple meals that fit the figures, as lines with name, state, grams and the same fields `parse` returns, favouring the saved foods listed and foods sold in South African supermarkets; at most 6 lines per meal. Schema enforces max 3 ideas and 6 lines. Uses `MEAL_AI_MODEL` and the same timeout and `fail(...)` wrapping as `parse`.
- Fake `suggest`: two fixed ideas, "Chicken and rice" (150 g chicken breast cooked, 150 g basmati rice cooked) and "Eggs on toast" (100 g egg, 60 g wholewheat toast), each line with an `estimate` so no USDA lookup is needed.
- `suggestFromAi`: `no-room` as in Task 6, before any AI call. Snapshot the owner's ingredient ids, call `services.ai.suggest` once, flatten every idea's lines into one `workOutLines` call (so at most one `resolve`), split the results back per idea, drop ideas with any unmatched line. Read the full rows of newly created ingredients with `getIngredients`, then `deleteIfUnused` each, keeping their figures in the pick's `MixLine` with `ingredientId: null`. Fit each idea with `fitParts` using `stepsAround(food, aiGrams)`; drop ideas that cannot fit under the ceiling. Cards are `ai: true` with `estimateNote` from the lines' sources; title is the idea's name.
- `MealAiUnavailableError` and `isAiBusy` give the action's existing AI-unavailable message; saved-food cards already on screen stay.
- Panel: "Ask AI for something else" under the saved-food cards (hidden on `no-room`); AI cards show an "AI idea" tag.
- Update every other `MealAi` implementer the compiler flags (test doubles) with a `suggest` that returns `[]`.

- [ ] **Step 1: Write the failing tests:**
  - `meal-ai.test.ts`: `suggestPrompt` includes "400 kcal" and "30 g protein" for the owner's example and lists saved food names; the gateway `suggest` with a mock model returning two ideas yields two `MealIdea`s, and a malformed answer throws `MealAiUnavailableError` (follow the existing `parse` tests' mock pattern).
  - `suggest.test.ts`: `suggestFromAi` with the fake services returns cards marked `ai: true` with totals under the ceiling; afterwards the owner's `ingredient` table has no new rows; with no room it makes no AI call (spy on `services.ai.suggest`); a counting spy shows at most one `suggest` and one `resolve` per call.
- [ ] **Step 2: Run** `npx vitest run src/server/meal-ai.test.ts src/server/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Add the e2e** `Ask AI shows ideas and logging one saves its foods`: press Suggest, then "Ask AI for something else", see a card tagged "AI idea", check My foods does not list "chicken breast" yet, log it, then My foods lists it. Clean up.
- [ ] **Step 5: Run** `npx vitest run`, `npx tsc --noEmit`, `npm run lint`, `npx playwright test`. Expected: all PASS.
- [ ] **Step 6: Commit** `feat(suggest): ask the AI for other meal ideas, portions set by the app`.

### Task 10: Owner's live check (after deploy)

Not code. Once merged and deployed, the owner checks on the phone:
- Today shows the Macros panel; logging breakfast moves the bars, and a typed kcal entry shows the "logged without macros" line.
- Week shows "Macros so far" with sensible averages.
- At dinner time with a planned dinner: Suggest offers "Instead of dinner", Log this replaces it, Undo brings it back.
- Ask AI returns ideas within about 20 s and logging one adds its foods to My foods; an idea not logged adds nothing.
- At the phone's font size the panel rows do not wrap awkwardly.
