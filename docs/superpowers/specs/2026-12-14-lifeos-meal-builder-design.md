# LifeOS: meal builder (plan 2) design

Date: 2026-12-14
Status: approved by the owner, 2026-12-15
Parent design: `2026-12-14-lifeos-design.md` (sections 7.4, 7.5, 7.7 and 7.10). Where this document differs from the parent, this document wins for plan 2.

## 1. Intent and why

The owner's first frustration with their current tools is that creating a meal and its ingredients is slow. Success for this plan: a recipe typed in plain words becomes a saved meal with kcal and macros per portion in about a minute, and the owner can log what they ate from it straight away.

Plan 1 gave the forecast, but food can only be entered as a name and a kcal figure. Plan 2 makes food entry fast and gives it macros, without waiting for the week planner (plan 3) or shop prices (plan 4).

## 2. Goals

- **Meals tab.** A new bottom tab listing saved recipes. Create, edit, duplicate and delete.
- **Meal builder.** The owner types the ingredients in plain words and how many portions the recipe makes. AI turns the text into ingredient lines. Each line gets nutrition automatically and shows where its numbers came from. The recipe shows totals and per-portion kcal and macros.
- **Remembered ingredients.** An ingredient matched once is reused in every later recipe without another lookup.
- **Fix a line.** Tapping a line lets the owner change its amount, rematch it to another food, or type the label values themselves.
- **Log a saved meal** (on Today). Pick a recipe and a portion, and it is logged with kcal and macros.
- **Type what you ate** (on Today). One line of text, parsed the same way, shown for confirmation, then logged.

## 3. Non-goals (plan 2)

- **Shop products, barcodes and prices.** These arrive with plan 4. No product search, no shop links, no Checkers nutrition.
- **Open Food Facts.** It works mainly by barcode, and barcodes arrive with plan 4's shop products. Left to plan 4 (builder's call).
- **Week planner, household eaters, one-tap confirm of planned meals.** Plan 3.
- **Recipe links or importing a web page.** Text only. An ingredient list copied from a website still works because it is text.
- **Cooking method or steps.** A recipe has an optional free-text notes field and nothing more.
- **Offline building or logging.** The builder and both new Today entries need a connection.
- **Barcode scanning.** Still out of v1.

## 4. Anti-goals

- **Slower than typing kcal by hand.** If building or logging needs more taps than the plan 1 kcal entry for a typical meal, it has failed. No forced confirmation step per ingredient.
- **Estimates shown as exact.** Every AI-estimated line is labelled "estimate", and a recipe or log entry that includes one is flagged as an estimate.
- **Logged history that changes behind the owner's back.** Editing a recipe or an ingredient never changes entries already logged.
- **Raw and cooked confused.** "80 g rice" and "1 cup cooked rice" must resolve to different foods.
- **Strava data in any AI call.** Unchanged from the parent design. The AI calls in this plan receive only the typed text and the list of saved ingredient names.

## 5. Constraints

- **AI** through the AI SDK and the Vercel AI Gateway, using a small Claude model with structured output (parent 7.1). Needs a Gateway key in Vercel and locally (new env var, see 9).
- **USDA FoodData Central** API for generic foods. Free, needs an api.data.gov key (new env var). Limit 1,000 requests an hour per key, far above one owner's use.
- **Cost.** Near zero: a recipe costs at most two small AI calls and a handful of USDA requests, and remembered ingredients cost nothing.
- **Locale.** Metric, South African English. Energy stored in kcal, shown in the owner's unit (kcal or kJ) as plan 1 does.
- **Phone first,** one-handed, as plan 1.
- **Tests never call the real AI or USDA.** Both sit behind interfaces with fakes for unit and e2e tests.

## 6. Approaches considered

| | Approach | Trade-offs |
|---|---|---|
| **A (chosen)** | AI reads the text, the server finds the numbers. One AI call turns the recipe into structured lines and matches them to saved ingredients. For new generic foods the server queries USDA in plain code. Packaged items or anything USDA cannot match get an AI estimate. | One or two cheap AI calls per recipe, often none for nutrition once common ingredients are saved. Fast (a few seconds). Each step is ordinary code, easy to test. |
| B | AI runs the whole thing with tools ("search USDA", "search saved ingredients"), working line by line. | Copes better with odd inputs, but several AI round trips: slower (often 10 to 20 seconds), dearer, results vary run to run and are hard to test. Works against the one-minute goal. |
| C | No AI for reading text: a hand-written parser for quantities and units, USDA search, AI only for estimates. | Cheapest, but breaks on everyday phrasing ("half an avocado", "a handful of spinach", "2 tins chopped tomatoes"). |

The owner picked A on 2026-12-14.

## 7. Decided by the owner (2026-12-14)

- **Packaged and branded items get a labelled AI estimate now.** When plan 4 links a real shop product, its label values replace the estimate.
- **Plan 2 is the builder plus logging from it:** the Meals tab, "Log a saved meal" and "Type what you ate" on Today.
- **Approach A.**
- **Plan 2 builds on the visual redesign** (branch `ui-balance`, uncommitted at the time of writing) once it is committed and merged into `main`. The two new Today controls go inside the redesign's quick-add panel, the Meals tab joins its icon tabs, and new screens follow its look. Decided 2026-12-15.
- Accepted in playback: no confirmation step per ingredient (lines are matched automatically and tapped only to fix); ingredients are remembered; raw and cooked are kept apart; portions are a count; a log entry copies its numbers at the time it is logged; text input only.

## 8. How it works

### 8.1 Building a recipe

```
Meals > Chicken rice bowl                makes [4]
  200 g chicken breast, raw      330 kcal   USDA
  1 cup basmati rice, dry        675 kcal   USDA
  ½ avocado                      120 kcal   USDA
  1 tbsp olive oil               120 kcal   USDA
  2 tbsp sweet chilli sauce       90 kcal   estimate ⓘ
  ──────────────────────────────────────────────
  Per portion   334 kcal   P 16  C 40  F 11
```

1. The owner enters a name, the portion count (a whole number, 1 or more, default 1) and the ingredients as free text, one or many per line, and taps "Work it out".
2. **Parse (AI call 1).** The server sends the text and the list of saved ingredient names (with their ids) to the model. The model returns, for each ingredient it finds: the original text fragment, a display name, raw or cooked or not applicable, quantity and unit as written, grams (or millilitres converted to grams) for that quantity, whether it is a generic food or a packaged or branded product, and either the id of a saved ingredient it matches or a USDA search phrase. Unit conversion ("1 cup", "half an avocado", "a handful") is the model's job, and the grams it chose are shown so the owner can correct them.
3. **Saved ingredients first.** A line that matched a saved ingredient uses that ingredient's stored nutrition. No further lookup.
4. **USDA for new generic foods.** For each new generic line the server searches USDA FoodData Central (Foundation and SR Legacy data only; Branded is US products and is excluded) with the search phrase and keeps up to five candidates. If any new lines remain, **AI call 2** receives all of them at once with their candidates and picks one per line or says none fits. USDA's own ranking is often poor for plain words (builder's call, owner can override).
5. **AI estimate for the rest.** Packaged or branded lines, and generic lines where no USDA candidate fits, get per-100 g values estimated by the model in the same call 2, marked as estimates.
6. Each new ingredient is saved with its nutrition per 100 g and its source (USDA with the food's id, estimate, or typed by the owner). The recipe lines are saved with the original text, the grams and the ingredient they point to.
7. The recipe shows each line's kcal and source badge, recipe totals, and per-portion kcal, protein, carbs and fat. Values display in the owner's energy unit.

A recipe can be saved even if some lines failed (see 8.6); the failed lines show as "needs fixing" and count as 0 until fixed, and the recipe says so.

### 8.2 Fixing a line

Tapping a line opens a small panel with:

- **Amount:** edit the grams.
- **Match:** search box over saved ingredients and USDA (generic) together; pick one.
- **Label values:** type kcal (or kJ), protein, carbs and fat per 100 g from a pack. This is optional and exists for packaged items the owner wants exact before plan 4.
- **Remove** the line.

**A fix is for good, not just for the line** (builder's call). The parse matches new text against saved ingredient names, so a wrong ingredient left in place would be matched again next time. Therefore:

- **Rematching** a line replaces the food behind that line's ingredient: the ingredient keeps its name, takes the new food's nutrition and source, and every recipe using it changes. If the owner picks an existing saved ingredient instead, the line is repointed to it, and the wrongly made ingredient is deleted when no line uses it any more.
- **Label values** on a packaged or estimated ingredient update that ingredient in place (source `label`). On a generic USDA ingredient they do not overwrite it; they create a new packaged ingredient named from the line's text and repoint that line only, so "bread" from USDA stays intact for other recipes.
- Two brands of the same thing coexist by name: "sweet chilli sauce" and "Woolworths sweet chilli sauce" are separate ingredients because the typed names differ.

No separate ingredient management screen in plan 2; fixes happen from a line.

Log entries already made keep their numbers (8.4).

Editing the ingredient text of a saved recipe and tapping "Work it out" again reparses the whole text. Lines whose text fragment is unchanged keep any fixes the owner made (builder chooses how to detect "unchanged").

### 8.3 Meals tab

- Bottom tabs become Today, Meals, Progress, using the redesign's icon tabs.
- The list shows each recipe's name and per-portion kcal, newest edited first, with an "estimate" mark if any line is an estimate. A search box filters by name once there are more than about ten.
- Duplicate copies a recipe with " (copy)" appended. Delete asks for confirmation; log entries made from it keep their numbers.

### 8.4 Log a saved meal (Today)

- In the redesign's quick-add panel, alongside the existing food entry, a "Log a saved meal" control: pick a recipe (searchable list, most recently logged first), a portion (0.5 steps, default 1), and the day (defaults as plan 1 does, including the 00:00 to 04:00 rule).
- It writes one `food_log` row with source `recipe`, the recipe's name, the portion's kcal and macros, a link to the recipe (set to null if the recipe is later deleted), and `isEstimate` true if any line in the recipe was an estimate, with a source note naming the estimated items.
- The numbers are copied at logging time. Editing the recipe later does not change the entry.
- The entry is edited or deleted like any other food row. An edit keeps the recipe link, the estimate flag and the source note; a hand-edited figure stays marked as an estimate if it was one (builder's call). The same applies to entries from 8.5.

### 8.5 Type what you ate (Today)

```
Add food
  [ 2 eggs, 2 slices brown toast, butter        ]  [Work it out]

  2 eggs, large               143 kcal  USDA
  2 slices brown bread        160 kcal  USDA
  1 tsp butter                 34 kcal  USDA
  Total 337 kcal  P 18  C 29  F 16          [Log it]  [Change]
```

- Same parse and lookup as 8.1, with the result shown on Today for confirmation. "Log it" writes one `food_log` row with source `text`, a name made from the typed line (trimmed to the field's limit), totals, and the estimate flag and note as in 8.4. "Change" lets the owner fix lines as in 8.2 before logging.
- Ingredients found here are saved and reused by later recipes and entries.
- The plan 1 manual kcal entry stays, as the fallback when AI is unavailable.

### 8.6 When things fail

- **AI unavailable or times out:** the typed text is kept, a plain message says the meal could not be worked out right now, and the owner can retry. On Today the manual kcal entry remains.
- **USDA unavailable:** generic lines fall back to an AI estimate, labelled, and can be rematched later.
- **Something the parser could not read:** the line is shown as "needs fixing" with its original text.
- **Limits:** ingredient text up to 2,000 characters and 40 lines per recipe (builder may tune).

### 8.7 Data model (additions)

- `ingredient`: owner, display name, state (raw, cooked, n/a), kind (generic, packaged), kcal, protein, carbs and fat per 100 g, nutrition source (`usda`, `estimate`, `label`), USDA food id when sourced from USDA, timestamps. Unique on owner plus normalised name plus state. Plan 4 adds product links and a `product` source.
- `recipe`: owner, name, portions, ingredient text as typed, notes, timestamps.
- `recipe_line`: recipe, position, original text fragment, quantity and unit as written, grams, ingredient (nullable for "needs fixing").
- `food_log`: add `recipe` to the source enum and a nullable `recipe_id` (set null on recipe delete). Rows from 8.5 use the existing `text` source.

Per-line and per-portion nutrition are calculated, not stored, except in `food_log` where the copy is the point.

The parent design called the ingredient table `canonical_ingredient`. The builder may keep either name.

### 8.8 Configuration

New env vars, added to `.env.example` with placeholders and set in Vercel for Production by the owner: the AI Gateway key and the USDA FoodData Central key. Without them locally, dev uses the fakes (5) so the app still runs.

## 9. Builder's calls (owner can override)

- USDA Foundation and SR Legacy only, with an AI pick among up to five candidates (8.1 step 4).
- Open Food Facts deferred to plan 4.
- "Label values" fix option (8.2) so packaged items can be exact before plan 4.
- Bottom tab order Today, Meals, Progress.
- Portion count whole numbers for recipes; logged portions in 0.5 steps.
- One `food_log` row per logged meal or typed line, not one per ingredient.
- Fixes apply to the ingredient for good; label values on a generic food make a separate packaged ingredient (8.2).
- Edits to logged entries keep the recipe link and estimate flag (8.4).
- Limits in 8.6.

## 10. Left to the builder

AI prompt wording and model choice within the small Claude tier, schema details and indexes, name normalisation for the unique key, how unchanged lines are detected on reparse, search UI details, where the shared parse and lookup code lives, fake implementations for tests, and visual styling within plan 1's look.

## 11. Before the build

- The `ui-balance` redesign is committed and merged into `main`. Plan 2 is written against that code, not the plan 1 layout.
- The owner creates a Vercel AI Gateway key and a USDA FoodData Central key (api.data.gov) and sets them in Vercel for Production. Not needed to start building, since tests and dev run on fakes.
- Plan 1 follow-ups tagged "before plan 3" are not needed for plan 2.
