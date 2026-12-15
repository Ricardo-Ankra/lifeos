# LifeOS Plan 3: Week Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner plans the week's meals by slot and eater, sees each day's planned kcal and macros against the target, confirms a planned meal on Today with one tap, and the forecast counts the plan.

**Architecture:** Three new tables (`eater`, `plan_item`, `plan_item_eater`) and a nullable unique `food_log.plan_item_id`. Server modules `eaters.ts` and `plan.ts` hold all rules and are tested against PGlite like plans 1 and 2. Planned kcal is always worked out live from the recipe (approach A); confirming writes an ordinary `food_log` row through `logRecipe`, linked to the plan item. `server/week.ts` feeds unconfirmed, unskipped plan items the owner eats into the unchanged `computeWeekForecast`. A Week tab, a Household section in Settings and a Planned section on Today call the modules through server actions.

**Tech Stack:** As plan 2 (Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Drizzle, PGlite in tests, zod 4, Vitest, Playwright). No new dependencies. No AI calls.

**Spec:** `docs/superpowers/specs/2026-12-15-lifeos-week-planner-design.md` (approved 2026-12-15). Parent: `docs/superpowers/specs/2026-12-14-lifeos-design.md`. Read the plan 3 spec in full before starting. Use the class names in `src/components/ui.ts` and the in-place panel patterns in `src/components/quick-add.tsx`, `src/components/entry-forms.tsx` and `src/components/meals/line-list.tsx`.

## Global Constraints

- Everything in plans 1 and 2's Global Constraints still holds: strict TypeScript; South African English; no em dashes, en dashes or Unicode minus signs anywhere (code, copy, comments, commit messages); kcal stored, shown in the owner's unit via `EnergyText`/`formatEnergy`; 360 px phone; validation rejects rather than clamps owner input; Strava data never in an AI call.
- Slots, in this order everywhere: `breakfast`, `lunch`, `dinner`, `snack`, shown as Breakfast, Lunch, Dinner, Snacks. The forecast's `Slot` type in `src/domain/forecast.ts` and the new `meal_slot` enum use these values.
- Eaters: name 1 to 40 characters after trimming, unique per owner ignoring case; portion factor 0.1 to 3.0 with at most one decimal place; at most 10 eaters including the owner. The owner's row is named `You`, has `is_owner` true, cannot be deleted, and exactly one exists per owner.
- Planning window: a week may be planned (and shown) only if its Monday is from 8 weeks before to 8 weeks after the current week's Monday, where the current week is `weekStartOf(logDayFor(now))`.
- Confirm, Log a different portion, Skip and Undo are allowed only for plan items whose day is on or before `logDayFor(now)`.
- `logRecipe` portions: 0.1 to 10 with at most one decimal place. A confirm logs `portions` = the owner's factor exactly.
- One log entry per plan item (unique `food_log.plan_item_id`). Confirm is idempotent.
- Confirmed log entries copy their numbers at logging time and are never recalculated. Unconfirmed plan items are always worked out from the recipe and factors as they are now.
- Every server function takes `(db, userId, ...)`, checks ownership, and throws `ValidationError` or `NotFoundError` from `server/errors.ts` like the existing modules.
- Exact copy used in tests:
  - `You can plan up to 8 weeks back or ahead.`
  - `You can confirm a meal on its day or later.`
  - `Undo the confirm first.`
  - `You're offline. This needs a connection.`
  - `Planned later: <energy>`
  - `Also logged: <energy>`
  - `Includes <slots>, planned and not yet confirmed.` where `<slots>` is the lower-case slot names joined as in "breakfast", "breakfast and lunch", "breakfast, lunch and dinner".

## Review Focus

1. **The 00:00 to 04:00 window.** At 01:30 on Wednesday, Today is Tuesday's log day: Tuesday's dinner shows on Today and can be confirmed, and Wednesday's breakfast cannot. Pinned in Task 4 (`confirm uses the log day, not the calendar day`).
2. **A double tap on Confirm**, or Confirm in two tabs. Expected: one log entry, the same id returned both times, no unique-key crash surfacing to the owner. Pinned in Task 4 (`confirming twice gives one entry`, including two concurrent calls with `Promise.all`).
3. **A recipe edited after a confirm.** Expected: the confirmed entry keeps its kcal; an unconfirmed copy of the same recipe on another day changes; the forecast counts each once. Pinned in Task 5 (`recipe edit moves planned, not confirmed`).
4. **An owner factor that is not a half (0.3, 1.2).** Expected: Confirm logs exactly that many portions and the logged kcal equals the planned kcal shown. Pinned in Task 4 (`confirms an owner factor of 0.3`).
5. **Copying last week across a year boundary** (week of 28 December 2026 copied into the week of 4 January 2027) and a source week outside the 8-week window. Expected: same weekday and slot, eaters as they are now, everything `planned`; the source week's age does not matter. Pinned in Task 3 (`copies across a year boundary`, `copies from outside the window`).

---

## File Structure

```
apps/web/
  drizzle/0002_*.sql                      generated
  src/db/schema.ts(.test)                 meal_slot enum, eater, plan_item, plan_item_eater, food_log.plan_item_id
  src/domain/plan.ts(.test)               slot order and names, todayPlanNotes, joinSlots
  src/server/eaters.ts(.test)             owner row, list, add, update, delete
  src/server/plan.ts(.test)               week window, add, eaters, remove, copy, loadWeekPlan, counts
  src/server/plan-log.ts(.test)           confirm, log a different portion, skip, undo
  src/server/recipes.ts                   + recipeNutrition(db, userId, ids)
  src/server/food-log.ts(.test)           portions in tenths, plan link, totals refused over the edit limits
  src/server/meal-ai.ts(.test)            fail() logs through describeError
  src/server/week.ts(.test)               planned meals passed to the forecast
  src/app/(app)/settings/household.tsx    Household section (client)
  src/app/(app)/settings/household-actions.ts
  src/app/(app)/settings/page.tsx         renders Household
  src/app/(app)/week/page.tsx             Week tab
  src/app/(app)/week/actions.ts           planning and plan-log actions
  src/components/week/day-strip.tsx
  src/components/week/plan-slot.tsx       slot, add form, plan item panel
  src/components/planned-meals.tsx        Today's Planned section, shares the item actions
  src/components/use-online.ts            online state hook
  src/components/bottom-tabs.tsx          + Week tab, CalendarIcon
  src/components/icons.tsx                + CalendarIcon
  src/components/forecast-strip.tsx       unconfirmed note links to the Week day
  src/components/meals/recipe-actions.tsx delete copy counts planned meals
  src/app/(app)/today/page.tsx            Planned section, Eaten from the forecast, notes
  src/app/(app)/form-fields.ts            revalidateScreens adds /week
  public/sw.js                            /week readable offline
  e2e/settings.spec.ts                    + household
  e2e/week.spec.ts                        new
  e2e/today.spec.ts                       + planned meal confirm
```

---

### Task 1: Plan 2 leftovers and logRecipe for planned meals

**Files:**
- Modify: `apps/web/src/server/meal-ai.ts`, `apps/web/src/server/food-log.ts`, `apps/web/src/components/food-panel.tsx` (portions input step and hint only)
- Test: `apps/web/src/server/meal-ai.test.ts`, `apps/web/src/server/food-log.test.ts`

**Interfaces:**
- Produces:
  - `PORTIONS_MESSAGE` becomes `'Choose 0.1 to 10 portions.'`
  - `TOO_BIG_MESSAGE = 'That is more than one entry can hold. Log fewer portions.'` for `logRecipe` (field `portions`) and `'That is more than one entry can hold. Split it into smaller entries.'` for `logTyped` (field `form`).

Rules: portions valid when finite, from 0.1 to 10, with at most one decimal place, checked as `Math.abs(portions * 10 - Math.round(portions * 10)) < 1e-9` (0.3 passes; 0.25 fails). A logged total whose kcal is above 10,000 or any macro above 1,000 g is refused with the message above, because the food edit form (`foodSchema`, `macro()`) cannot hold it (spec 9.2; the spec's preferred "make the form accept it" would need an unbounded form, so the loggers refuse instead). `meal-ai.ts` `fail()` logs `meal AI <call> failed: ${describeError(err)}` and nothing else.

- [ ] **Step 1: Write the failing tests:**
  - `meal-ai.test.ts` `a failed call logs no owner text`: a model that throws `new Error('2 eggs and toast')` makes `console.error` receive a string without `2 eggs`.
  - `food-log.test.ts` `logs 0.3 and 1.2 portions`; `rejects 0.25, 0, 0.05 and 10.1 portions` with "Choose 0.1 to 10 portions."
  - `refuses a recipe log above 10,000 kcal`: a recipe at 1,500 kcal per portion, 7 portions, gives `ValidationError` on `portions` with the TOO_BIG message and writes nothing.
  - `refuses typed food above 10,000 kcal`: 3 lines of 4,000 g of an ingredient at 900 kcal per 100 g (108,000 kcal), field `form`.
  - Update the existing `rejects 0.25, 0 and 10.5 portions` test to the new rule.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/meal-ai.test.ts src/server/food-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `food-panel.tsx` set the saved-meal portions input to `step="0.1"` and `min="0.1"`; leave its default at 1.
- [ ] **Step 4: Run** `pnpm --filter web test`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`. Expected: all PASS.
- [ ] **Step 5: Commit** `fix(server): AI errors log no owner text; portions in tenths; refuse entries too big to edit`.

---

### Task 2: Schema and migration

**Files:**
- Modify: `apps/web/src/db/schema.ts`, `apps/web/src/domain/forecast.ts` (import `Slot` from the schema type or keep a literal type that matches)
- Create: `apps/web/drizzle/0002_*.sql` (generated)
- Test: `apps/web/src/db/schema.test.ts`

**Interfaces:**
- Produces (exported, added to `schema`):
  - `mealSlotEnum = pgEnum('meal_slot', ['breakfast', 'lunch', 'dinner', 'snack'])`, `type MealSlot`. `Slot` in `domain/forecast.ts` stays the same four-value union; add a type-level check (`const _same: MealSlot extends Slot ? (Slot extends MealSlot ? true : never) : never = true;`) so they cannot drift.
  - `eater`: `id` uuid pk, `userId`, `name` text, `portionFactor` double not null, `isOwner` boolean not null default false, `position` integer not null, `createdAt`. Unique index `eater_user_name_unique` on (`userId`, `lower(name)`); partial unique index `eater_one_owner` on (`userId`) where `is_owner`.
  - `planItem`: `id` uuid pk, `userId`, `day` date (string mode), `slot` mealSlotEnum, `recipeId` uuid not null (fk recipe, `onDelete: 'cascade'`), `position` integer not null, `skipped` boolean not null default false, `createdAt`, `updatedAt`. Index `plan_item_user_day_idx` on (`userId`, `day`).
  - `planItemEater`: `planItemId` (fk planItem, cascade), `eaterId` (fk eater, cascade), primary key on both.
  - `foodLog.planItemId` uuid null (fk planItem, `onDelete: 'set null'`), unique `food_log_plan_item_unique`.

- [ ] **Step 1: Write the failing tests** in `schema.test.ts`:
  - `one owner eater per user, names unique ignoring case`: a second `isOwner` row throws; "Sam" then "sam" for one user throws; another user's "Sam" succeeds.
  - `deleting a recipe removes its plan items and clears food_log.plan_item_id`.
  - `deleting an eater removes its plan_item_eater rows only`.
  - `one food_log row per plan item`.
- [ ] **Step 2: Run** `pnpm --filter web test src/db/schema.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add the tables, then generate** with `pnpm --filter web db:generate`. Check the SQL has no destructive statements and that the partial and expression indexes are present (write them with Drizzle's `uniqueIndex(...).on(sql\`lower(${t.name})\`)` and `.where(sql\`${t.isOwner}\`)`).
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(db): eaters, plan items and the plan link on food_log`.

---

### Task 3: Eaters and planning on the server

**Files:**
- Create: `apps/web/src/server/eaters.ts`, `apps/web/src/server/plan.ts`, `apps/web/src/domain/plan.ts`
- Modify: `apps/web/src/server/recipes.ts`
- Test: `apps/web/src/server/eaters.test.ts`, `apps/web/src/server/plan.test.ts`, `apps/web/src/domain/plan.test.ts`

**Interfaces:**
- Consumes: Task 2 tables; `weekStartOf`, `logDayFor`, `addDays`, `weekDays`, `Day`; `Nutrition`, `times`, `addUp`.
- Produces:
  - `domain/plan.ts`: `type PlanStatus = 'planned' | 'skipped' | 'confirmed'`; `SLOTS: readonly Slot[]` (the order above); `SLOT_NAMES: Record<Slot, string>` (`Breakfast`, `Lunch`, `Dinner`, `Snacks`); `joinSlots(slots: Slot[]): string` (lower-case names, "a", "a and b", "a, b and c"); `todayPlanNotes(items: { slot: Slot; kcal: number; status: PlanStatus }[], now: Date): { countedSlots: Slot[]; laterKcal: number }` where `countedSlots` are the distinct slots of `planned` items whose `SLOT_TIMES` has passed (all of them when the calendar day is past the log day), and `laterKcal` sums the other `planned` items.
  - `recipes.ts`: `recipeNutrition(db, userId, recipeIds: string[]): Promise<Map<string, { name: string; perPortion: Nutrition; hasEstimate: boolean }>>`, built from the existing `viewsOf`.
  - `eaters.ts`:
    - `type EaterView = { id: string; name: string; factor: number; isOwner: boolean }`
    - `ensureOwnerEater(db, userId): Promise<EaterView>` (creates `You`, 1.0, position 0 if missing; safe to call concurrently: insert on conflict do nothing, then select)
    - `listEaters(db, userId): Promise<EaterView[]>` (owner first, then by position; calls `ensureOwnerEater`)
    - `addEater(db, userId, input: { name: string; factor: number }): Promise<EaterView>`
    - `updateEater(db, userId, id: string, input: { name?: string; factor: number }): Promise<void>` (the owner's name stays `You`)
    - `eaterDeleteImpact(db, userId, id): Promise<{ planItems: number; removed: number }>` (plan items with this eater; of those, items with no other eater)
    - `deleteEater(db, userId, id): Promise<void>` (refuses the owner with `ValidationError({ form: "You can't remove yourself." })`; deletes plan items left with no eaters in the same transaction)
    - Messages: name `Enter a name, up to 40 characters.`; duplicate `You already have someone with that name.`; factor `Choose a portion from 0.1 to 3.0.`; count `You can have up to 10 people.`
  - `plan.ts`:
    - re-exports `PlanStatus` from `domain/plan.ts`
    - `type PlanItemView = { id: string; day: Day; slot: Slot; recipeId: string; recipeName: string; hasEstimate: boolean; eaters: EaterView[]; ownerEats: boolean; portionsTotal: number; owner: Nutrition | null; status: PlanStatus; logId: string | null }` where `owner` is the logged figures when confirmed, else `perPortion × owner factor`, and null when the owner does not eat it; `portionsTotal` is the sum of the eaters' factors.
    - `type DayPlan = { day: Day; items: PlanItemView[]; alsoLogged: Nutrition | null; total: Nutrition | null }`: items in slot order then position; `alsoLogged` sums that day's `food_log` rows with no plan item shown on that day (null if none); `total` is `alsoLogged` plus every owner item that is confirmed or planned (not skipped), null when the day has neither.
    - `checkPlanWeek(weekStart: Day, now: Date): Day` (a Monday inside the window, else `ValidationError({ weekStart: 'You can plan up to 8 weeks back or ahead.' })`)
    - `loadWeekPlan(db, userId, weekStart: Day, now: Date): Promise<DayPlan[]>` (7 days)
    - `addPlanItems(db, userId, input: { recipeId: string; slot: Slot; days: Day[]; eaterIds: string[] }, now: Date): Promise<string[]>` (1 to 7 distinct days, each inside the window; at least one eater, all owned; appended at the end of each slot)
    - `setPlanItemEaters(db, userId, id: string, eaterIds: string[], now: Date): Promise<void>` (at least one; refuses removing the owner from a confirmed item with `Undo the confirm first.`)
    - `removePlanItem(db, userId, id: string): Promise<void>` (refuses a confirmed item with `Undo the confirm first.`)
    - `copyLastWeek(db, userId, weekStart: Day, now: Date): Promise<number>` (target week checked; refuses with `ValidationError({ form: 'This week already has meals planned.' })` when not empty; copies items from `weekStart - 7`, same weekday, slot, position and current eaters, `skipped` false; returns the count)
    - `countPlanItemsForRecipe(db, userId, recipeId: string): Promise<number>`
    - `ownerPlannedForForecast(db, userId, weekStart: Day): Promise<{ day: Day; slot: Slot; kcal: number; skipped: boolean }[]>`: plan items the owner eats with no linked log entry, kcal = perPortion kcal × owner factor now.

- [ ] **Step 1: Write the failing tests:**
  - `domain/plan.test.ts`: `joinSlots` for 1, 2 and 3 slots; `todayPlanNotes` at 15:00 with planned breakfast 400, lunch 600, dinner 700 and a confirmed snack gives `countedSlots ['breakfast', 'lunch']`, `laterKcal 700`; at 01:30 the next calendar day all planned slots count and `laterKcal` is 0.
  - `eaters.test.ts`: `creates the owner once` (two concurrent `listEaters` calls give one `You`); `adds, renames and refactors an eater`; `rejects factor 0.05, 3.1 and 0.25 and an empty or 41-character name`; `refuses an eleventh person`; `refuses deleting the owner`; `deleting the only eater of a meal removes that meal and keeps shared ones` (impact reports `{ planItems: 2, removed: 1 }` first).
  - `plan.test.ts`: `adds a meal to three days in one call`; `rejects a week outside the window` and a non-Monday; `day totals match the rules` (a day with a confirmed item, a planned item, a skipped item, an item the owner does not eat, and one off-plan log entry: total = confirmed logged + planned + off-plan; `alsoLogged` = the off-plan entry); `owner not eating gives owner null and portionsTotal of the others`; `portionsTotal sums factors` (You 1.0, Sam 0.8, Mia 0.5 gives 2.3); `refuses removing a confirmed item`; `copies last week` (status planned, eaters current, skipped reset); `refuses to copy into a week with meals`; `copies across a year boundary` (2026-12-28 into 2027-01-04); `copies from outside the window` (target inside, source 9 weeks back); `ownerPlannedForForecast leaves out confirmed items and items the owner does not eat`.
- [ ] **Step 2: Run** `pnpm --filter web test src/domain/plan.test.ts src/server/eaters.test.ts src/server/plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `db.transaction` where a function writes more than one statement. Every query filters by `userId`.
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): household eaters and week planning`.

---

### Task 4: Confirm, skip and undo

**Files:**
- Create: `apps/web/src/server/plan-log.ts`
- Modify: `apps/web/src/server/food-log.ts`: `logRecipe` input gains `planItemId?: string`; when given, the row gets `source: 'planned'` and `planItemId` set
- Test: `apps/web/src/server/plan-log.test.ts`

**Interfaces:**
- Consumes: `logRecipe` with `planItemId` (Task 1), `listEaters` (Task 3), Task 2 tables.
- Produces:
  - `confirmPlanItem(db, userId, id: string, now: Date): Promise<{ logId: string }>`: owner must eat it, it must not be skipped (`ValidationError({ form: 'Undo the skip first.' })`), its day must be on or before `logDayFor(now)` (else `You can confirm a meal on its day or later.`). Logs `portions` = owner factor, `day` = the item's day, `planItemId` set. If a log entry already exists for the item, returns it. A unique violation from a concurrent confirm is caught and the existing entry returned.
  - `logPlanItemPortion(db, userId, id: string, portions: number, now: Date): Promise<{ logId: string }>`: same rules, given portions (Task 1 limits). If already confirmed, refuses with `Undo the confirm first.`
  - `skipPlanItem(db, userId, id: string, now: Date): Promise<void>`: day rule as above; refuses a confirmed item with `Undo the confirm first.`
  - `unskipPlanItem(db, userId, id: string): Promise<void>`
  - `undoConfirm(db, userId, id: string): Promise<void>`: deletes the linked log entry; a no-op if none.

- [ ] **Step 1: Write the failing tests:**
  - `confirms the owner's portion`: owner factor 1.0, recipe 600 kcal per portion: one `food_log` row, source `planned`, kcal 600, `planItemId` set, day = the item's day.
  - `confirms an owner factor of 0.3`: kcal equals `loadWeekPlan`'s planned `owner.kcal` for the item before confirming; name "<recipe>, 0.3 portions".
  - `confirming twice gives one entry`: sequential calls return the same `logId`; `Promise.all` of two calls gives one row.
  - `confirm uses the log day, not the calendar day`: `now` 2026-12-16T23:30:00Z (01:30 on Thursday 17th in Johannesburg) confirms Wednesday's dinner on 2026-12-16 and refuses Thursday's breakfast.
  - `refuses a future day, a skipped item and an item the owner does not eat`.
  - `logs a different portion`: 1.5 portions logged; then a second call refuses with `Undo the confirm first.`
  - `undo returns it to planned`: after `undoConfirm`, no row, `loadWeekPlan` shows `planned`; deleting the entry through `deleteFoodEntry` has the same effect.
  - `skip and unskip`; `cannot skip a confirmed item`.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/plan-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): confirm, skip and undo planned meals`.

---

### Task 5: The forecast counts the plan

**Files:**
- Modify: `apps/web/src/server/week.ts`
- Test: `apps/web/src/server/week.test.ts`

**Interfaces:**
- Consumes: `ownerPlannedForForecast` (Task 3).
- Produces: `loadWeekForecast` and `carryShortfall` unchanged in signature; `computeWeekForecast` receives `planned` per day from `ownerPlannedForForecast`. No change to `domain/forecast.ts` beyond Task 2's type check.

- [ ] **Step 1: Write the failing tests** in `week.test.ts`:
  - `planned meals count on future days`: a planned dinner of 700 kcal on a future day makes that day's `intake` 700 and changes `projected`.
  - `today counts planned meals after their slot time`: at 15:00, planned lunch 600 counts and planned dinner 700 does not.
  - `a confirmed meal counts once`: one confirmed and one unconfirmed copy of a 600 kcal recipe on the same past day give intake 1,200, and the day is flagged `unconfirmed`.
  - `skipped and not-eaten meals do not count`.
  - `recipe edit moves planned, not confirmed`: after editing the recipe's ingredient grams, the unconfirmed copy's kcal changes and the confirmed one's does not.
- [ ] **Step 2: Run** `pnpm --filter web test src/server/week.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): the week forecast counts planned meals`.

---

### Task 6: Household in Settings

**Files:**
- Create: `apps/web/src/app/(app)/settings/household.tsx`, `apps/web/src/app/(app)/settings/household-actions.ts`
- Modify: `apps/web/src/app/(app)/settings/page.tsx`, `apps/web/src/app/(app)/form-fields.ts`
- Test: `apps/web/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: Task 3 eater functions; `readValues`, `failed`, `succeeded`, `EntryState`, `revalidateScreens`.
- Produces:
  - `revalidateScreens()` also revalidates `/week`.
  - Actions: `addEaterAction(prev: EntryState, form: FormData)` (fields `name`, `factor`), `updateEaterAction(prev, form)` (fields `id`, `name`, `factor`), `deleteEaterAction(form: FormData)` (field `id`).
  - `Household({ eaters, impacts }: { eaters: EaterView[]; impacts: Record<string, { planItems: number; removed: number }> })`.

Screen: a "Household" section below the existing form. One row per eater: name, "<factor> portion" (for example "1.0 portion", "0.8 portion"), and an Edit button opening the row in place (name, Portion field `step="0.1"`, Save, and for non-owners Delete with a confirm step). The owner's row shows `You` and only the Portion field. Delete confirm copy: with no impact, "Remove Sam?"; otherwise "Sam is in 3 planned meals. 1 of them has no one else and goes too." (singular forms "1 planned meal", "It has no one else and goes too."). An "Add someone" button opens Name and Portion (default 1.0). Hint under the section: "A portion of 1.0 is one portion of a meal. Shopping amounts and the Week tab use these."

- [ ] **Step 1: Write the failing e2e test** in `settings.spec.ts`, `manages the household`: Settings shows `You` with `1.0 portion`; add "Sam" at 0.8; add "sam" again and see `You already have someone with that name.`; edit Sam to 0.7; set You to 1.2 then back to 1.0; delete Sam, confirm, and Sam is gone.
- [ ] **Step 2: Run** `pnpm --filter web e2e e2e/settings.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web e2e`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(ui): household eaters in Settings`.

---

### Task 7: Week tab

**Files:**
- Create: `apps/web/src/app/(app)/week/page.tsx`, `apps/web/src/app/(app)/week/actions.ts`, `apps/web/src/components/week/day-strip.tsx`, `apps/web/src/components/week/plan-slot.tsx`, `apps/web/src/components/use-online.ts`
- Modify: `apps/web/src/components/bottom-tabs.tsx`, `apps/web/src/components/icons.tsx`, `apps/web/src/components/meals/recipe-actions.tsx`, `apps/web/src/app/(app)/meals/[id]/page.tsx`
- Test: `apps/web/e2e/week.spec.ts`

**Interfaces:**
- Consumes: Tasks 3 and 4 functions (including `listEaters`), `loadWeekForecast`, `listRecipes(db, userId, 'logged')`, `MealPicker`, `ForecastStrip`, `EnergyText`.
- Produces:
  - `TabId` gains `'week'`; tabs Today, Week, Meals, Progress; `CalendarIcon` in the existing `Svg` style.
  - `useOnline(): boolean` (`navigator.onLine` plus `online`/`offline` events; true during server render).
  - Week actions (all call `requireOwner`, then `revalidateScreens`): `addPlanItemsAction(prev: EntryState, form: FormData)` (fields `recipeId`, `slot`, `days` (repeated), `eaterIds` (repeated), `weekStart`); `setPlanItemEatersAction(prev, form)` (`id`, `eaterIds`); `removePlanItemAction(form)`; `copyLastWeekAction(form)` (`weekStart`); `confirmPlanItemAction(id: string): Promise<{ error?: string }>`; `logPlanItemPortionAction(prev, form)` (`id`, `portions`); `skipPlanItemAction(id)`, `unskipPlanItemAction(id)`, `undoConfirmAction(id)` each returning `Promise<{ error?: string }>`. `ValidationError` messages come back as `error`; anything else is logged with `logUnexpected` and returns `'Something went wrong. Try again.'`
  - `PlanItemPanel({ item, eaters, unit, today })` in `plan-slot.tsx`: the in-place panel with eater checkboxes and Save, Remove, and, when `item.day <= today`, the Confirm, Log a different portion, Skip and Undo controls. Exported for Task 8.

Screen (spec 7.2): `/week?start=<Monday>&day=<date>`. An invalid or out-of-window `start` redirects to `/week`; a `day` outside the shown week falls back to the default (today's log day if inside the week, otherwise Monday). Header "Week" with the range ("14 to 20 Dec", "28 Dec to 3 Jan"), previous and next arrow links (hidden at the window edges), and "Copy last week" when the week is empty and last week is not. The day strip: seven buttons (links) with the short weekday, the day number and the day's `total` kcal or a centred dot when null; the selected day marked with `aria-current="date"`. The selected day's heading "Tuesday 15 December" with "<total> of <daily target>" and P, C, F grams. Then four slots in order, each with a heading, an add button labelled "Add to <Slot>", and its items: recipe name, owner energy or "not eating", the eaters' names joined with commas, "· <n> portions" when anyone besides the owner eats, an `estimate` mark when `hasEstimate`, and a status word `Logged` or `Skipped` when not planned. After Snacks, "Also logged: <energy>" when `alsoLogged` is set. Then the week's `ForecastStrip`. With no saved recipes, the slots are replaced by "Build a meal first, then plan it here." linking to `/meals/new`. The add form: `MealPicker`, eater checkboxes (all ticked), day chips for the week's seven days (the selected day ticked), "Add". All buttons that write are disabled when `useOnline()` is false, with `You're offline. This needs a connection.` shown once at the top. On the recipe page, the delete confirm adds "It's planned once. That planned meal goes too." or "It's planned <n> times. Those planned meals go too." when `countPlanItemsForRecipe` is above 0.

- [ ] **Step 1: Write the failing e2e test** `e2e/week.spec.ts` (storage state and `setProfile` as `today.spec.ts`; build a meal "Week test oats" through the Meals screens with `100 g oats`, Makes 1):
  - `plans a meal on two days and copies the week`: open Week (next week via the next arrow, so today's balance is untouched), Add to Breakfast, pick "Week test oats", tick Monday and Tuesday, Add. Both days show the meal in the strip total; Monday's Breakfast lists it with `You`. Open the next week again, see "Copy last week", use it, and the meal is on that week's Monday and Tuesday. Remove both copies at the end.
  - `shows portions for the household`: with Sam (0.8) added in Settings, a meal planned for You and Sam shows `You, Sam · 1.8 portions`; untick You and it shows `not eating`. Delete Sam at the end.
  - `stops at the window edge`: following the next arrow 8 times hides it.
- [ ] **Step 2: Run** `pnpm --filter web e2e e2e/week.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web e2e`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`. Expected: all PASS, including the existing specs (update any that count tabs).
- [ ] **Step 5: Commit** `feat(ui): Week tab for planning meals by slot and eater`.

---

### Task 8: Planned meals on Today, and offline

**Files:**
- Create: `apps/web/src/components/planned-meals.tsx`
- Modify: `apps/web/src/app/(app)/today/page.tsx`, `apps/web/src/components/forecast-strip.tsx`, `apps/web/src/components/forecast-strip-lines.ts`, `apps/web/public/sw.js`
- Test: `apps/web/e2e/today.spec.ts`, `apps/web/e2e/pwa.spec.ts`, `apps/web/src/components/forecast-strip-lines.test.ts`

**Interfaces:**
- Consumes: `loadWeekPlan`, `todayPlanNotes`, `joinSlots`, `PlanItemView`, the Task 7 actions and `PlanItemPanel`, `useOnline`.
- Produces:
  - `PlannedMeals({ items, eaters, unit, today })`: section titled "Planned", hidden when there are no owner items today; rows grouped under the slot names; each row: name, owner energy, and either a **Confirm** button (one tap, calls `confirmPlanItemAction`, no form) and a ⋯ button (`aria-label="More for <name>"`) that opens `PlanItemPanel`, or the status `Logged` / `Skipped` with an **Undo** button.
  - `dayFlagNotes(f: WeekForecast)` returns `{ text: string; href: string | null }[]`; the unconfirmed note's `href` is `/week?start=<weekStart>&day=<first unconfirmed day>`. Update its callers (Today, and Progress if it uses it) to render the note as a link when `href` is set.
  - Confirm, Undo and the ⋯ panel's buttons on Today are disabled when `useOnline()` is false, with the offline note shown once above the Planned rows.

Today page (spec 7.3): the Planned section sits between `QuickAdd` and `ForecastStrip`, showing today's owner items from `loadWeekPlan` (filter `ownerEats`). "Eaten" becomes `forecast.days[todayIndex].intake`. Under the Eaten and Burnt line, when `countedSlots` is not empty, `Includes <slots>, planned and not yet confirmed.`, and when `laterKcal > 0`, `Planned later: <energy>`. Remaining stays `dailyTarget.intake - eaten`. `sw.js` `READABLE_PAGES` becomes `['/today', '/week', '/progress']` and the cache name is bumped so clients pick up the change.

- [ ] **Step 1: Write the failing tests:**
  - `forecast-strip-lines.test.ts`: `the unconfirmed note links to the first unconfirmed day`.
  - `today.spec.ts` `confirms a planned meal in one tap`: plan "Today test toast" (`50 g bread`, Makes 1) for today's Snacks on the Week tab (Snacks so the slot time never counts it before confirming), go to Today, the Planned section lists it with its energy, Eaten is unchanged, Planned later shows its energy; tap Confirm, the row shows `Logged`, Eaten rises by the meal's kcal and Today's entries list it; Undo puts Eaten back; open ⋯, Skip, the row shows `Skipped`; Undo; remove the plan item on the Week tab at the end.
  - `pwa.spec.ts`: `/week` loads offline after one online visit, and its Add buttons are disabled with `You're offline. This needs a connection.`
- [ ] **Step 2: Run** `pnpm --filter web test src/components/forecast-strip-lines.test.ts`, `pnpm --filter web e2e e2e/today.spec.ts`, `pnpm --filter web e2e:pwa`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test`, `pnpm --filter web e2e`, `pnpm --filter web e2e:pwa`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(ui): planned meals on Today with one-tap confirm; Week readable offline`.

---

### Task 9: Live check (owner checkpoint)

No code. After the branch is merged and pushed (only with the owner's go-ahead), the production build applies migration 0002 through `scripts/migrate-on-deploy.ts`. Confirm the build log shows "Migrations applied (postgres)." and `/sign-in` returns 200. Then ask the owner to check on their phone: add one household member in Settings; plan two meals for tomorrow on the Week tab, one shared; tomorrow, confirm one from Today and skip the other.
