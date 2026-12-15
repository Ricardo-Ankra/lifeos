# LifeOS: week planner (plan 3) design

Date: 2026-12-15
Status: approved by the owner, 2026-12-15
Parent design: `2026-12-14-lifeos-design.md` (sections 7.2, 7.3, 7.7, 7.9, 7.10 and 7.11). Where this document differs from the parent, this document wins for plan 3.

## 1. Intent and why

The owner plans the week's meals ahead and shops once. Two of the frustrations in the parent design are still open after plans 1 and 2. The app has no forecast of where the week will land, because it knows nothing about meals that are planned but not yet eaten. And logging a meal that was already decided still takes several taps.

Plan 3 lets the owner lay out the week, see each day's planned kcal and macros against the target, and confirm a planned meal on Today with one tap. The forecast already counts planned meals as eaten unless skipped (parent 7.3). Plan 3 gives it the planned meals.

Success: on Sunday evening the owner fills next week in a few minutes, mostly by copying last week and swapping a few meals. During the week, each planned meal is one tap to confirm, and the forecast strip shows a projected week built from the actual plan.

## 2. Goals

- **Household eaters** in Settings. Each eater has a name and a portion factor. The owner is always an eater, at 1.0 by default.
- **Week tab.** A new bottom tab showing Monday to Sunday. Each day has four slots (Breakfast, Lunch, Dinner, Snacks). Each slot holds zero or more planned meals. Each planned meal is a saved recipe plus the set of eaters eating it.
- **Planning.** Add a saved meal to a slot, on one or more days at once. Change who eats it, or remove it. Copy last week into an empty week.
- **Daily totals.** Each day shows the owner's planned kcal and macros against the daily target. The week shows the forecast strip.
- **Planned meals on Today.** Today lists the planned meals the owner eats today, by slot. Each has a one-tap **Confirm**, plus a menu to log a different portion or to skip it. Confirmed and skipped meals can be undone.
- **Forecast fed by the plan.** Planned meals the owner eats count in the forecast as the parent design says: eaten unless skipped, today's only after their slot time.
- **Plan 2 leftovers** (section 9).

## 3. Non-goals (plan 3)

- **Shopping list, packs and prices.** Plan 4. Plan 3 stores the eater sets that plan 4 will scale by.
- **Offline confirm and skip.** The parent design (7.1) queues confirm and skip when offline. Plan 3 moves that queue to plan 4, which needs the same queue for ticking shopping lines, so it is built once (builder's call). In plan 3, Today and Week are readable offline, and Confirm and Skip are disabled offline with a note.
- **Planning a different portion for the owner ahead of time.** The owner's planned portion is their eater factor. A different portion is chosen when confirming. Revisit if planning double portions turns out to be common.
- **Drag and drop, or moving a planned meal.** Remove it and add it again.
- **AI meal suggestions or an automatic plan.**
- **Logging for other eaters.** Only the owner's portion is ever logged (parent 7.9).
- **Strava.** Plan 5. Exercise still comes from manual workouts.

## 4. Anti-goals

- **Counting a meal twice.** A confirmed planned meal counts once, through its log entry, never also as planned.
- **Counting meals the owner does not eat.** A planned meal whose eaters do not include the owner never touches the owner's intake, Today or the forecast.
- **Confirming that takes more than one tap.** Confirm logs the owner's portion straight away, with no form.
- **Silent changes to what was logged.** Editing a recipe changes the kcal of meals still planned, but never the kcal of meals already confirmed.
- **Planning slower than typing it into a note.** Adding a meal to several days is one form, and copying last week is one button.

## 5. Constraints

- Everything from the parent design still holds: phone-first at 360 px wide, South African English, kcal shown by default with the kJ option, Africa/Johannesburg days with the 00:00 to 04:00 rule, Monday to Sunday weeks.
- Strava data stays out of every AI call. Plan 3 makes no AI calls.
- Builds on what exists: the forecast engine already takes planned meals with a slot and a skipped flag (`computeWeekForecast`, `planned: []` in `server/week.ts` today). `food_log.source` already has a `planned` value. `logRecipe` already logs a portion of a recipe. The `plan_week` table already holds the carry-in.

## 6. Approaches considered

| | Approach | Trade-offs |
|---|---|---|
| **A (chosen)** | A plan table separate from the log. Planned kcal is worked out from the recipe as it is now. Confirming writes an ordinary log entry linked to the planned meal. The forecast counts each planned meal once: through its log entry if confirmed, as planned if not, not at all if skipped. | Recipe edits flow into the plan. Today's entries list only what was eaten. Needs a join between plan and log in the week query. |
| B | Write planned meals into the log ahead of time as pending entries. | The forecast reads one table. But pending entries hold stale kcal after a recipe edit, moving or removing a planned meal means finding and rewriting log rows, and Today's entries fill with food not yet eaten. |

The owner handed the choice to the builder on 2026-12-15, and A was chosen.

Several meals per slot, not one, decided on the builder's recommendation and accepted by the owner on 2026-12-15: a slot often holds more than one thing (oats and coffee, yoghurt and an apple), and changing one-per-slot later would mean reshaping the data.

## 7. How it works

### 7.1 Household eaters (Settings)

- A **Household** section in Settings lists the eaters in order. The owner's row is first, named "You", and cannot be deleted. Its factor can be changed.
- Add an eater with a name (1 to 40 characters, unique among the owner's eaters, case ignored) and a portion factor from 0.1 to 3.0, to one decimal place. At most 10 eaters.
- Edit an eater's name or factor. A factor change applies to every planned meal, past and future, since planned kcal is always worked out live. It never changes confirmed log entries.
- Delete an eater (not the owner). They are removed from every planned meal. A planned meal left with no eaters is removed too. The confirm text says how many planned meals that removes, if any.
- The owner's eater row is created on first use (first visit to Settings or Week), so no migration of existing data is needed.

### 7.2 Week tab

Bottom tabs become **Today, Week, Meals, Progress**. Shop arrives with plan 4.

Route `/week`, showing the week that contains today's log day. `/week?start=YYYY-MM-DD` shows another week, where the date must be a Monday. Previous and next arrows move a week at a time. Planning is allowed from 8 weeks back to 8 weeks ahead of the current week (builder's call).

A seven-column grid does not fit 360 px, so the phone layout is a day strip plus one day at a time (builder's call; the owner can override):

```
‹  15 to 21 Dec  ›                       [Copy last week]
 Mon   Tue   Wed   Thu   Fri   Sat   Sun
 1,820 1,760 ·     ·     ·     ·     ·        (owner's planned kcal; · = nothing planned)
 ───────────────────────────────────────
 Tuesday 16 December       1,760 of 1,850 kcal
 P 142 g · C 160 g · F 58 g

 Breakfast                                  +
   Oats with berries       420 kcal   You, Sam
 Lunch                                      +
   Chicken and rice        610 kcal   You
 Dinner                                     +
   Beef stew               730 kcal   You, Sam, Mia · 2.3 portions
 Snacks                                     +
   (nothing planned)

 [forecast strip for the week]
```

- The selected day defaults to today's log day when the shown week contains it, otherwise Monday. It is kept in the URL (`?start=…&day=…`) so a refresh or the back button returns to it.
- Each planned meal row shows the recipe name, the **owner's** kcal (per-portion kcal × owner's factor; shown as "not eating" if the owner is not among its eaters), the eaters' names, and the total portions when anyone besides the owner eats (sum of the eaters' factors). A recipe with estimated or unmatched lines carries the same "estimate" mark the Meals tab uses.
- Day totals are the owner's kcal and protein, carbs and fat for the **whole day**, against the daily intake target from the forecast: every log entry for that day (confirmed planned meals at their logged figures, plus anything else logged) and every planned meal the owner eats that is neither confirmed nor skipped. This is the forecast's full-day intake, and for today it includes meals whose slot time has not yet come (builder's call: the Week tab shows the plan for the day, while Today's balance follows the slot-time rule). When the day has log entries that are not linked to a planned meal on screen (off-plan food, or a confirmed meal whose recipe was later deleted), one line under Snacks says "Also logged: 350 kcal", so the visible rows add up to the total.
- Tapping **+** on a slot opens the add form in place: the meal picker (the same searchable list as "Log a saved meal", most recently logged first), eater checkboxes (all eaters ticked by default), and day chips for the shown week (the selected day ticked). Saving adds one planned meal per ticked day, in that slot.
- Tapping a planned meal opens it in place: change its eaters, remove it, and, for today and past days, the same Confirm, Log a different portion, Skip and Undo actions as Today (7.3). Removing a confirmed planned meal is refused with a note to undo the confirm first, so a log entry is never orphaned by accident.
- **Copy last week** shows only when the shown week has no planned meals. It copies every planned meal from the week before, to the same weekday and slot, with the eaters it has now, as planned (not confirmed or skipped). The week copied from may lie outside the 8-week window; only the week copied into must be inside it. Meals whose recipe was deleted are already gone. If last week is empty too, the button is hidden.
- If there are no saved recipes, the Week tab says so and links to Meals.

### 7.3 Planned meals on Today

- A **Planned** section sits between the quick actions and the forecast strip. It lists today's planned meals the owner eats, grouped by slot in slot order, each with the owner's kcal.
- **Confirm** (one tap) logs the owner's portion: `logRecipe` with portions = the owner's factor, day = the planned meal's day, `logged_at` = now, source `planned`, linked to the planned meal. The row then shows "Logged" with **Undo**.
- `logRecipe` accepts portions from 0.1 to 10 to one decimal place (relaxed from halves), so every owner factor confirms exactly and the logged kcal equals the planned kcal shown (builder's call). Plan 2's "Log a saved meal" control may keep stepping in halves.
- A **⋯** button on each row offers **Log a different portion** (0.1 to 10 portions, one decimal place; the field starts at the owner's factor) and **Skip**. The parent design said swipe or long-press; a visible button is used instead because it is discoverable and works with a screen reader (builder's call).
- **Skip** marks the planned meal skipped. The row shows "Skipped" with **Undo**.
- **Undo** of a confirm deletes the linked log entry, and the meal is planned again. Deleting that log entry from Today's entries has the same effect. Undo of a skip returns it to planned.
- Confirm is idempotent: confirming a planned meal that already has a log entry returns the existing entry and logs nothing new. This also keeps the door open for the plan 4 offline queue.
- Confirm, Log a different portion and Skip are allowed for today and past days only, never for a future day.
- **The balance.** Today's "Eaten" figure becomes the forecast's intake for today, so it includes unconfirmed planned meals whose slot time has passed (parent 7.3). When it does, a line beneath says so, for example "Includes lunch, planned and not yet confirmed." A second line shows what is still planned for later today: "Planned later: 730 kcal". "Remaining" stays the daily target minus Eaten.
- Past days with unconfirmed planned meals are already flagged by the forecast. The flag note on Today links to that day on the Week tab, where they can be confirmed or skipped.

### 7.4 Forecast

`server/week.ts` passes the week's planned meals to `computeWeekForecast` as `planned`, with:

- only planned meals whose eaters include the owner;
- `kcal` = the recipe's per-portion kcal now × the owner's factor now;
- `skipped` = the planned meal is skipped;
- planned meals that have a linked log entry left out, because the log entry is already in `food`.

The engine is unchanged. Its existing rules then apply: past days with unconfirmed planned meals are flagged "unconfirmed", today's count only after their slot time, future days use the plan.

### 7.5 Data model (additions)

- `eater`: id, user_id, name, portion_factor (double), is_owner (boolean), position, created_at. Unique (user_id, lower(name)). At most one owner row per user.
- `plan_item`: id, user_id, day (date), slot (enum breakfast, lunch, dinner, snack), recipe_id (references recipe, on delete cascade), position, skipped (boolean, default false), created_at, updated_at. Index (user_id, day).
- `plan_item_eater`: plan_item_id (on delete cascade), eater_id (on delete cascade), primary key on both.
- `food_log.plan_item_id`: nullable, references plan_item, on delete set null, unique. A log entry for a planned meal keeps its figures if the planned meal is later removed (for example by deleting the recipe).
- The forecast's `Slot` type and the new slot enum use the same four values.

### 7.6 Deleting things that plans point at

- **Deleting a recipe** removes its planned meals (cascade). Confirmed log entries stay, with their link cleared. The delete confirmation on the Meals tab says how many planned meals go with it, if any.
- **Deleting an eater**: see 7.1.
- **Removing the owner from a planned meal's eaters** takes it out of the owner's Today and forecast. If it was confirmed, the change is refused with a note to undo the confirm first.

### 7.7 Offline

Add `/week` to the service worker's readable pages, next to `/today` and `/progress`. Offline, the pages show their last copy; Confirm, Skip, Undo and all planning actions are disabled with the note "You're offline. This needs a connection." The queue arrives in plan 4.

### 7.8 Scope of one account

LifeOS stays a single-owner app (parent 3 and 7.9). Eaters never have accounts. All eater and plan rows are keyed by the owner's user id, and every server function checks ownership as the existing ones do. The owner's eater row is guarded on the server (it cannot be deleted, and there is exactly one), not only hidden in the UI.

### 7.9 Past days never confirmed

As the owner decided in the parent design (7.3, section 8), a planned meal that is never confirmed or skipped counts as eaten, also after the week has passed. There is no cut-off. The "unconfirmed" flag on Today links to the day on the Week tab, which is the place to correct it.

## 8. Edge cases the tests should pin

1. Between 00:00 and 04:00, Today and the Week tab treat yesterday as today (the log day), so last night's dinner is still confirmable as today's.
2. A recipe edited after one of its planned meals was confirmed: the log entry keeps its kcal; unconfirmed copies of the same recipe change.
3. A confirmed planned meal is never counted twice: the week forecast with one confirmed and one unconfirmed copy of the same recipe on the same day counts each once.
4. A planned meal the owner does not eat changes nothing on Today or in the forecast, but still shows on the Week tab with its eaters and portions.
5. Confirming twice (double tap, or two tabs) gives one log entry.
6. Copy last week across a year boundary (29 December to 4 January) lands on the right days.
7. Deleting an eater who is the only eater of some planned meals removes those meals and leaves the rest.
8. Week navigation stops at the 8-week limit in both directions.
9. An owner factor of 0.3 confirms, and the logged kcal equals the planned kcal shown.
10. A Week day total equals the forecast's full-day intake for that day, including off-plan log entries shown as "Also logged".

## 9. Plan 2 leftovers folded in

From the plan 2 final review, two items still need work:

1. **AI error logs.** `meal-ai.ts` `fail()` logs the AI SDK's error message, which can carry prompt text. Log through the shared `describeError` helper in `server/errors.ts` instead (the error name and a string `cause.code` only).
2. **Totals the edit form rejects.** `logRecipe` and `logTyped` can store an entry (for example a large portion) whose kcal or macros are above what the food edit form accepts, so the entry cannot then be edited. Make the edit form's limits accept anything the loggers can store, or have the loggers refuse such totals with a clear message. Builder's choice; the first is preferred.

The other parked plan 2 items were ruled harmless or already superseded in the plan 2 final review, and stay as they are.

## 10. Builder's calls (owner can override)

- Day strip plus one day at a time on the Week tab, instead of a seven-column grid.
- Planning allowed 8 weeks back and 8 weeks ahead.
- Eater factor 0.1 to 3.0, one decimal place; at most 10 eaters; names unique.
- `logRecipe` relaxed to 0.1 to 10 portions in tenths, so any owner factor confirms exactly.
- Week day totals show the whole day (logged plus planned), with an "Also logged" line for entries not shown under a slot.
- A visible ⋯ button instead of swipe or long-press.
- Offline confirm and skip moved to plan 4.
- A confirmed planned meal cannot be removed, or lose the owner as an eater, until the confirm is undone.
- Copy last week only into an empty week.
- Today's "Eaten" includes planned meals whose slot time has passed, labelled, to match the forecast.

## 11. Left to the builder

Component structure, the exact queries, how the add form and planned-meal panel open and close (follow the existing in-place panels on Today and Meals), copy wording within the style rules, and test strategy.
