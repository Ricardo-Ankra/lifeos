# LifeOS: macro tracking and meal suggestions

Date: 2026-12-22. Status: draft for the owner's approval.

## 1. Why

The app tracks the calorie deficit well, but the owner also has macro targets (protein, fat, carbs) and no way to see how the day or the week lines up with them. Today the macros are stored on every food entry and only show as planned totals on the Week tab.

The owner also wants help at the moment of choosing a meal: "it's dinner time, I have 400 kcal left and still need 30 g protein, 10 g fat and 20 g carbs; what meal and portions make that up?"

## 2. Goals, non-goals, anti-goals

Goals
- Show protein, fat and carbs eaten against target on Today (and on a past day), and how the week so far is tracking on the Week tab.
- Each day stands alone: a short day does not raise the next day's macro target (owner's decision).
- Suggest up to three meals, with portions, that fit what is left today as closely as possible, built from the owner's saved food first, with an "Ask AI for something else" button (owner's decision, approach C).
- When the figures cannot all be met, the suggestion protects them in this order: protein first, then calories (never over the room left), then fat and carbs, which give way (owner's decision).
- One tap logs a suggestion, with the same "Logged ... " note and Undo as Add food.
- When a planned meal is still unconfirmed today, the suggester can suggest **instead of** it, and logging the suggestion replaces that planned meal (owner's decision, 2026-12-22).

Non-goals
- No macro carry between days or weeks.
- No change to how the deficit, the room left or the week forecast are worked out.
- No new macro target settings: the existing Settings fields and defaults stay as they are.
- No suggestions for days ahead (the Week planner already covers planning) or for past days.
- No fibre, sugar, sodium or other nutrients.

Anti-goals (would make this a failure even if it works)
- Macro figures that disagree with the calorie figures on the same screen (the 2026-12-18 audit's main complaint about numbers was exactly this).
- Suggestions that are mathematically close but not food anyone would eat, such as "60 g olive oil" or six tiny amounts.
- A suggestion that goes over the room left to hit a fat or carb figure.
- An AI idea the owner did not log leaving new foods behind in My foods.
- Treating entries without macros (a typed kcal number) as zero protein without saying so.

## 3. Constraints

- AI Gateway free tier: 5 AI requests a minute; over it, calls hang about 20 s and fail. The saved-food path must use no AI at all. One press of "Ask AI" may make at most two calls (the idea call, plus the existing USDA resolve fallback).
- Model for the idea call: the meal AI's model (`google/gemini-2.5-flash-lite`, `MEAL_AI_MODEL`), free tier.
- kJ owners: every energy figure goes through `EnergyText`, as elsewhere.
- Another session has uncommitted work on branch `edit-meal-amounts` adding `food_log_line` (migration 0008) so logged entries keep their lines and can be edited. This work builds on main after that lands, and logging a suggestion should use the line model it introduces.
- Builder's call on ordering (settled after the builder check): step 1 (macro tracking) does not touch logging and can start at once. Steps 2 and 3 log through `logTyped` and `logRecipe` as they stand on main when their plan is written; if `food_log_line` has landed by then, those functions already write lines and the suggester passes the same ingredient ids and grams, so nothing extra is needed.
- Phone first: the Today screen is already long, so the new panel must stay compact.

## 4. Approaches

Where the suggested meals come from (the decision that shaped the build):

- A. Saved food only: My foods and saved meals, portions worked out by maths. Exact, instant, no AI. Limited to what has been saved.
- B. AI invents the meal and the portions; the app checks the figures. More variety, slower, less trustworthy portions, uses the rate limit every time.
- C. **Chosen.** A first, plus "Ask AI for something else": the AI only names the foods; the app looks them up through the existing "Work it out" pipeline and the same maths sets the portions, so AI ideas get exact figures too.

Dropped along the way: letting the AI set portions (worse figures than the maths); scaling saved meals only, without mixing My foods (would usually find nothing that fits).

How the week view counts macros:

- Make-up (a short protein day raises the following days' targets, like the deficit carry). Dropped by the owner: protein eaten late does not repair the earlier day, and the raised targets get awkward.
- **Chosen.** Standalone days: each day has the same target; the week reports how the days so far have done.

## 5. Design

### 5.1 Daily macro targets

One function gives the day's targets, used by Today, the Week tab and the suggester alike:

- Each of protein, fat and carbs is the Settings figure when set, otherwise the default from `defaultMacros(currentWeight, forecast.dailyTarget.intake)` (2.0 g protein and 0.8 g fat per kg; carbs fill the rest of the daily intake). This is what Settings already shows as the default, so the two agree.
- Current weight is the latest weigh-in (or the start weight), applied to every day of the week. Builder's call: no per-day weight history.
- No target can be worked out (no profile, no weight): the macro panel does not show, the same as the forecast's profile gate.

### 5.2 Macros eaten

Counted exactly as the calorie figures count, so the two never disagree:

- Today's bars count what Today's **Eaten** counts: food logged plus planned meals whose slot time has passed (the forecast's `intake` rule).
- A past day counts food logged plus planned meals never confirmed, as the forecast does.
- A food entry with no macros (a typed kcal number) adds its kcal to a separate "logged without macros" figure and nothing to the bars.
- "Left" figures (used by the suggester) take off every live planned meal for today, including later ones, matching Today's room line (`goalIntake − committed`). When the suggester is set to "instead of" a planned meal (5.5), that meal's figures are added back before suggesting.

### 5.3 Today

A **Macros** panel sits under the Balance section and week pill, above Add food. It shows the same panel on a past day, without the Suggest button.

```
Macros                                  
Protein  112 / 176 g  ███████░░░░  64 g left
Fat       41 / 70 g   ██████░░░░░  29 g left
Carbs    150 / 190 g  ████████░░░  40 g left
320 kcal logged without macros
[ Suggest a meal ]
```

- Over target: the bar fills and the end figure reads "12 g over"; protein over is shown in the normal colour (not a problem), fat and carbs over in coral.
- The "without macros" line only shows when there is such an entry.
- When planned meals later today are already taken off, the line used on the Balance section ("Planned later: ...") is not repeated here; the suggester's header says it instead (5.6).

### 5.4 Week tab

A "Macros so far" block at the top of the week's day list, for the current week and past weeks:

```
Macros so far (Mon to Thu)
Protein  avg 158 g a day of 176 g   on target 2 of 4 days
Fat      avg 66 g of 70 g           on target 3 of 4 days
Carbs    avg 201 g of 190 g         on target 3 of 4 days
```

- Days counted: past days of that week plus today (today so far). Future days are left out; days with nothing logged and nothing planned are left out and named ("Tue has nothing logged").
- Each past day's row keeps its existing P/C/F line and gains a small mark when protein was on target.
- On target (builder's call, written here so it can be checked): protein at least 90% of target; fat and carbs within 15% either side.

### 5.5 Suggester: what it aims for

Today only. The aim is today's left figures (5.2): protein left, fat left, carbs left, and the kcal ceiling, which is Today's room figure.

Instead of a planned meal (owner's decision):
- When today has live planned meals the owner eats that are not yet confirmed or skipped, the panel opens with a choice:
  ```
  Suggest for:  (•) Instead of dinner: Beef stir-fry   ( ) On top of what's planned
  ```
- "Instead of" lists each such planned meal (one choice per meal); the default is the next one by slot time that has not passed, else the latest one whose time has passed. "On top of what's planned" is the other choice.
- With "instead of" chosen, that planned meal's owner figures are added back to the ceiling and the macro left figures before scoring, and the panel header names it ("Instead of dinner: Beef stir-fry").
- With no such planned meal, there is no choice and suggestions are on top of what is logged, as described below.

- The ceiling is exactly Today's room figure (`goalIntake − committed`), uncapped, following the owner's 2026-12-18 decision to use the full goal everywhere with the minimum as a guard line. When that falls below the minimum, Today's existing guard note already says so; the suggester does not raise the ceiling.
- Room 0 or less: the panel says "No room left today" and offers no suggestions (the Ask AI button is hidden too).
- Protein left 0 or less: protein drops out of the score; the rest of the order stands.
- A fat or carb figure already over: that macro scores best at 0 g more.

Scoring, in the owner's order:
1. Protein shortfall costs the most. Going over on protein costs a little (more protein is fine; far more is a waste of the room).
2. Calories may never go over the ceiling (hard limit). Landing well under it costs a little, so the meal uses the room.
3. Fat and carbs: distance from their left figures, lowest weight.

Errors are taken relative to each target, so grams and kcal weigh fairly. Exact weights are the builder's, tuned with tests. One required case: the owner's own example (400 kcal, 30 g protein, 10 g fat, 20 g carbs left) must give suggestions with protein within 3 g of 30, kcal at most 400 and above about 340, fat and carbs over their figures where needed.

### 5.6 Suggester from saved food (no AI)

Candidates:
- Each saved meal with figures (no lines needing fixing), at 0.5 to 2 portions in quarter steps.
- Mixes of one to three My foods (`listFoods`). A food's amount is between 20 g and 400 g in 5 g steps, or 0.5 to 3 servings in half steps when it has a serving.
- Plate sense (anti-goal): a food that is mostly fat (80 g or more fat per 100 g, such as oil or butter) is never suggested alone and is capped at 15 g in a mix. The builder may add similar guards found in testing (such as no mix of three snack foods) and must cover them with tests using a realistic My foods list.

The maths: for each candidate, find the amounts that score best within those steps and the ceiling. A pure function in `src/domain/` with unit tests, no database. It must answer within 500 ms on the server for 100 saved foods and 30 saved meals; the builder may narrow the mixes first (for example, every mix must include a food with a fair amount of protein per kcal) to meet that.

Show the three best, no two built from the same set of foods, and at most one per saved meal:

```
Suggest for:  (•) Instead of dinner: Beef stir-fry   ( ) On top of what's planned

For 400 kcal · 30 g protein · 10 g fat · 20 g carbs left

Chicken breast and rice
  180 g chicken breast (cooked)
  120 g basmati rice (cooked)
  385 kcal · P 31 g · F 13 g · C 36 g
  [ Log this ]

Tuna wrap (saved meal) × 1.25
  360 kcal · P 30 g · F 9 g · C 34 g
  [ Log this ]

...
[ Ask AI for something else ]
```

- Each card shows the totals against what is left, so the trade-off (fat or carbs over) is visible.
- Nothing fits (no saved food, or every candidate breaks the ceiling at its smallest amount): "None of your saved food fits what's left." with the Ask AI button.
- **Log this**: a saved meal logs through the existing recipe log at the chosen portions; a mix logs as a typed-food entry through `logTyped` with each food's id and grams, named from its foods ("Chicken breast and basmati rice"). Both show the Add food panel's "Logged N kcal: name." note with the room line and Undo, and the bars and Balance update.
- With "instead of" chosen, the log replaces that planned meal in the same transaction, through `replacePlanItems` in `src/server/plan-log.ts`, as Eating out already does when a dish is logged in place of a planned meal. The note says so ("Logged 385 kcal: Chicken breast and basmati rice, instead of dinner."). Undo removes the entry and puts the planned meal back as it was. The builder checks whether the existing Undo (`undoLogAction`) already restores replaced plan items for Eating out and extends it if not.

### 5.7 Ask AI for something else

- A new `MealAi` method asks for up to three simple meals that fit the left figures, as food lines in the same shape `parse` returns (`ParsedLine`: name, state, grams), favouring the owner's saved foods (passed as `SavedRef`s, as `parse` does) and foods sold in South African supermarkets.
- Each idea goes through `workOutLines`, the same lookup "Work it out" uses (saved food, then USDA, then an AI estimate).
- The same maths as 5.6 then sets each food's amount, within half to one and a half times the AI's grams, so the AI picks the foods and the app picks the portions.
- The cards look the same as 5.6, marked "AI idea", with the existing estimate note where a food's figures are AI estimates.
- An idea the owner does not log leaves no new food behind in My foods (anti-goal). How (resolve without saving, or `deleteIfUnused` afterwards) is the builder's call.
- AI busy or unreachable: the existing AI-unavailable message; the saved-food cards stay on screen.
- Tests use the fake meal AI (`LIFEOS_FAKE_AI`), as the other AI features do.

## 6. Edge cases

- Day rollover at 04:00 (`logDayFor`): bars and suggestions follow the same "today" as the rest of Today.
- Owner sets only some targets in Settings: the rest use defaults; carbs default from the intake whether or not protein and fat are custom.
- Targets that add up to more kcal than the room (custom targets, or the minimum guard is binding): the ceiling still wins; protein leads; carbs and fat take the cut.
- The planned meal chosen for "instead of" is confirmed, skipped or replaced on another device before Log: the log is refused with a short message and the panel refreshes, rather than replacing something that has changed. (The existing follow-up noted for Eating out, that confirm and skip take no row lock, applies here too; the builder takes the lock if `replacePlanItems` does not.)
- A planned meal shared with other household members: replacing it affects only the owner's portion, as Eating out's replace already does.
- A log or Undo while the suggestion panel is open: the panel closes or refreshes; stale suggestions must not be logged against the new figures. Builder's call which.
- Offline: the panel shows its saved copy's bars; Suggest and Log need a connection and say so, as other server actions do.

## 7. Testing

- Unit: target function (custom, partial custom, defaults); macros eaten per day following the forecast's rules (planned slots, unconfirmed past days, entries without macros); week-so-far averages and on-target counts; the scorer and search, including the owner's example, the ceiling never broken, the fat-food guard, no-room and no-protein-left cases; the 500 ms budget.
- E2e: log food, see the bars and "left" figures change; a past day shows bars without Suggest; Week shows the so-far block; Suggest shows cards, Log this logs and Undo removes it; with a planned dinner, "instead of" adds its figures back, Log replaces it, Today no longer lists it as planned, and Undo brings it back; Ask AI with the fake AI shows cards marked "AI idea" and leaves no unlogged food in My foods.

## 8. Build order

1. Macro tracking: targets, macros eaten, Today panel, Week block.
2. Suggester from saved food, with logging and Undo.
3. Ask AI for something else.

Each step can ship on its own.

## 9. Left to the builder

- Exact scoring weights, search method and any narrowing of mixes, within 5.5 and 5.6.
- Further plate-sense guards beyond the fat rule, with tests.
- Colours and spacing of the bars, following the existing panel styles.
- How unlogged AI foods are kept out of My foods.
- Whether the suggestion panel closes or refreshes after another log.
