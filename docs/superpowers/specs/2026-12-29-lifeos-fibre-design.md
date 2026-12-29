# LifeOS: fibre

Date: 2026-12-29. Status: approved by the owner on 2026-12-29.

## 1. Why

The owner's words: "We are not logging Fibre. We should be doing this along with Macros." The app stores and shows protein, carbs and fat for every food, and nothing about fibre. The macros design of 2026-12-22 left it out on purpose; this design reverses that.

Success: the owner logs food exactly as today, and Today shows how much fibre they have had against a daily target, without claiming to know more than it does.

## 2. Goals, non-goals, anti-goals

Goals
- Every way of logging food records fibre when a figure exists.
- Today, a past day and the week show fibre against a daily target.
- Food with no fibre figure is shown as not known, with its calories, and never counted as zero.
- Saved USDA and Woolworths foods get their fibre once, from their sources, without the owner doing anything.

Non-goals
- No change to calories, the deficit, the forecast, carbs or any macro target.
- Meal suggestions still aim for protein, calories, fat and carbs only.
- No filling in of food already logged. It stays not known.
- No sugar, sodium, or split between soluble and insoluble fibre.

Anti-goals (a failure even if everything else works)
- A gap shown as 0 g, or a partly known total shown as if it were complete.
- Missing or odd fibre stopping a food from being saved or logged, or making its other macros count as missing.
- Plain meat, fish, eggs and dairy showing as "not known" every day.
- Extra AI requests while logging.

## 3. Approaches

- A. A fourth macro, always filled in. Simplest to show, but the app would have to guess wherever a pack or menu says nothing.
- **B. Its own figure, allowed to be unknown. Chosen by the owner on 2026-12-29.** Real figures where they exist, gaps shown as gaps. Touches more of the app than C.
- C. An AI estimate for each entry. Quickest, but ignores the real figures on labels and in USDA.

The owner also accepted, with B: the target in section 5, the layout in section 6.1, meal suggestions left alone, and logged food left as it is.

## 4. What fibre means here

- Fibre is grams of dietary fibre, per 100 g on a food and in total on a dish or an entry.
- It stands alone. South African labels print it separately from "glycaemic carbohydrate"; USDA counts it inside carbs. So it is never added to or taken from carbs or calories, and no check compares it with carbs, protein or fat. The one exception is the Burger King rule in 7.5.
- A food's fibre is a number from 0 to 100 g per 100 g, or not known. A figure outside that range from any automatic source becomes not known and the rest of the food is kept. One typed by the owner is refused with "Fibre per 100 g must be between 0 and 100 g."

### The none rule

USDA, packs and shop pages often leave fibre out for food that has none, such as meat, milk and oil. Fibre comes from plants, so those foods should read 0 g, not "not known". One rule covers every such gap:

**When a food has real figures but no fibre figure, the AI may say it has none. It may never put any other number on it.** An AI answer of exactly 0 becomes 0 g. Any other answer, or no answer, leaves the food not known.

The AI is told that fibre is 0 for plain meat, fish, eggs, plain dairy, oils and sugar, and not for anything crumbed, filled, sauced or made from plants. My call, after the reviewer pointed out that a pack of chicken or milk would otherwise be "not known" for good.

### Adding up

A total carries two figures: the grams known, and the calories of the food whose fibre is not known.

Example: 200 g of beans at 7.4 g per 100 g (254 kcal) and a 110 kcal wrap with no figure give 14.8 g known and 110 kcal not known.

Scaling (portions, servings, grams) scales both. A total is one of:
- **Complete**: no calories unknown.
- **Partly known**: some known, some not. Shown with "at least".
- **Not known**: every calorie is from food without a figure.

A meal line that still needs fixing counts towards nothing, as now.

## 5. Daily target

- 14 g for every 1,000 kcal of the week's daily intake, rounded to a whole gram, and never less than 25 g. At 1,900 kcal it is 27 g; at 1,600 kcal it is 25 g.
- "Daily intake" is the figure the macro defaults already use (`forecast.dailyTarget.intake`). My call: it is the same every day of the week, so a workout does not raise it.
- It is a minimum. Going over is never marked as bad.
- Settings gets "Fibre (g)" under Targets, after Carbs, a whole number from 1 to 100. Blank keeps the suggestion, shown as the placeholder.
- My call: the macros line on the Goal screen's plan cards gains it: "Protein 160 g, fat 64 g, carbs 171 g, fibre 27 g".

Sources: 14 g per 1,000 kcal is the [Institute of Medicine's Adequate Intake](https://pmc.ncbi.nlm.nih.gov/articles/PMC8634306/). At least 25 g a day is the [WHO's advice for adults](https://www.ncbi.nlm.nih.gov/sites/books/NBK594787/). The [2019 Lancet review](https://www.thelancet.com/article/S0140-6736(18)31809-9/fulltext) found the greatest benefit at 25 to 29 g a day.

## 6. What the owner sees

### 6.1 Today, and a past day

A fourth row in the Macros panel, under Carbs. It counts what the other rows count: food logged, plus planned meals whose time has passed.

```
Fibre                    at least 18 / 27 g
[=============-------]   9 g left
420 kcal logged without fibre
```

| The day so far | Figure | Below the bar |
|---|---|---|
| Complete, or nothing logged | 18 / 27 g | 9 g left |
| Partly known | at least 18 / 27 g | 9 g left |
| Target reached | 33 / 27 g, with "at least" if partly known | 6 g over, in the normal colour |
| Not known | not known / 27 g | nothing; the bar is empty |

- "N kcal logged without fibre" shows for a partly known or not known day.
- My call: 25 kcal or less of unknown food in a day is ignored, so black coffee does not put "at least" on every day.
- My call: when the same calories are also "logged without macros", one line says "N kcal logged without macros or fibre".
- The bar's screen-reader label says the same as the figure, such as "Fibre at least 18 of 27 g".

### 6.2 Week

"Macros so far" gets a Fibre row:

```
Fibre        avg at least 22 g a day of 27 g
on target 3 of 4 days with enough known
```

- A day counts for this row when at least half of its calories have a fibre figure. The other rows are unchanged. My call: without this, the days before release would drag the average towards zero.
- On target means the known fibre is at least 90% of the target, the rule protein uses.
- "at least" shows when any counted day is partly known. "with enough known" shows only when this row counts fewer days than the others.
- When no day counts, the row says "Not enough of your food has a fibre figure yet."

### 6.3 Where macros are listed in one line

These lines end with "Fibre 8 g", "Fibre at least 8 g" or "Fibre not known": a meal's totals, the label screen's per 100 g and total, the total while editing a logged entry's amounts, and the planned day's totals on Week. The word is written out because F already means fat. Meal suggestion cards and the menu list are unchanged.

### 6.4 Forms

- **Label screen, a meal line's Label values, and My foods**: a "Fibre (g)" box after Fat. It may stay blank, which means not known on a new food. The other three are still required.
- **Add food and Edit, under "Macros and day"**: an optional "Fibre (g)" box.
- **Restaurant dish**: an optional box. Blank scales the old fibre with the new calories, as the other macros do, and stays not known if it was not known.
- Commas and points both work, as in the other figure boxes.
- My call: in My foods, a food without a figure shows "no fibre figure" in the list, so the owner can find the ones worth typing in.

Saving rules
- Changing only the fibre of a saved food keeps where its other figures came from. A USDA food stays a USDA food.
- Saving a form without touching the fibre box leaves the stored figure exactly as it was, even though the box shows one decimal.
- My call: a blank box on the label screen or a meal line's Label values never wipes a figure the food already has, so rescanning a pack without a fibre row is safe. The entry being logged uses the kept figure too. The exception is a food whose figures were an AI estimate: a figure above 0 is dropped, as in 7.4. Only My foods can clear a figure.
- Editing an entry's total: if the fibre box still holds what it showed, the known grams stay, and the unknown calories stay but never exceed the new calories. A figure the owner changes is the whole entry's fibre, so nothing is unknown. A cleared box means not known. A box that starts blank and stays blank stays not known.

## 7. Where the figures come from

### 7.1 USDA

- Nutrient 1079, in both the search results and the single-food answer.
- Missing is not zero. USDA's Foundation foods leave fibre out for meat and dairy: raw chicken breast, beef tenderloin, cheddar, ricotta and plain yoghurt all came back without it on 2026-12-29. The none rule settles these.
- For typed food, photos and meal ideas the AI's own estimate of the food is already in the same answer, so the rule applies at once. A USDA food the owner picks by hand has no such answer, so it is settled by the morning job.

### 7.2 Typed food, meal photos and AI meal ideas

- A matched USDA food uses USDA's figure. A gap follows the none rule.
- Otherwise the AI's estimate, which already carries the other four figures, also carries fibre. It is asked for in the same request, with the wording in section 4.
- The AI may leave fibre empty. The estimate is then kept with fibre not known.

### 7.3 Labels

- The photo reader also returns the printed dietary fibre, and never estimates it. When the pack has no such row it answers 0 for a food the none rule covers, and nothing for any other. Either way the owner sees it in the box before saving. "Less than 0.5 g" is read as 0.5.
- A per-serving figure is scaled to 100 g with the others.
- Missing fibre never raises "Check these figures against the label."

### 7.4 Woolworths

- The product page's NUTRITIONAL row whose name is "Dietary fibre", ignoring case and trailing marks. The saved sample prints it as "Dietary fibre#".
- When a food takes a product's figures it takes the product's fibre too. If the page has no fibre row, a food that was at 0 g stays at 0 g, and any other becomes not known until the morning job applies the none rule. An estimate above 0 is never kept beside pack figures.

### 7.5 Restaurants

- **Burger King** publishes `fiber` per item. On 2026-12-29, 99 of the 115 items with full macros had a figure above zero and 16 had 0. One of those, the Boerewors Burger, has 54 g of carbs, so its 0 is a mistake. Rule: a published 0 on a main or a side with more than 20 g of carbs is not known. Drinks and desserts keep their 0.
- **Nando's** publishes dietary fibre per 100 g for all 90 dishes that have full macros. It is scaled to the serving like the rest. "<0.2" is read as 0.2; this reading applies to fibre only, so no dish enters or leaves the menu because of it.
- **Steers** and **Roman's** publish none: not known.
- **Other menus**: printed fibre when the menu gives it; otherwise the estimate that already fills missing macros, scaled the same way.
- **Checked dishes and lighter orders**: the same AI request also estimates fibre. A lighter order takes off the fibre saved, never below 0. If either figure is missing the result is not known.
- Saved Burger King and Nando's menus show fibre after the owner taps refresh on them. A dish the owner has corrected is still left alone by a refresh.

## 8. Filling in saved foods

This runs inside the existing morning price job (06:00 and 06:30 South African time), after the prices, so nothing new is scheduled and no screen waits for it. The first run after release does most of the work.

It takes saved foods with no fibre figure that have not been looked up before:

| Saved food | First looked up from | If that has no figure |
|---|---|---|
| USDA | its USDA number | the none rule |
| Taken from a Woolworths product | that product's page | the none rule |
| Label | nowhere | the none rule |
| AI estimate | an AI estimate of its fibre | not known |

- **The AI's part here is my addition.** The owner was told only about USDA and Woolworths, and that label foods wait for them to type a figure. That stays true for any label food with fibre in it; plain chicken or milk becomes 0 g by itself. The estimate row matters because the app reuses saved foods, so one saved earlier from an estimate would stay "not known" every time. Its other figures are already AI estimates.
- All the foods that need the AI share one request, up to 20 a run, using the existing estimate call.
- Only fibre is written, never another figure, and only if the food still has no fibre and the same source as when it was picked. An edit the owner makes meanwhile wins.
- Each food remembers when it has been through every step it needs, whether or not a figure was found, so it is not asked for again. A failure (no connection, a limit, a block) does not count, and the next run tries again. Linking or matching a food to a new source clears that memory.
- At most 30 USDA foods, 10 Woolworths pages and one AI request a run, within 40 seconds. The job has 300 seconds and prices use up to 240.
- Woolworths pages go through the same polite client. If the price run was blocked or failed, the Woolworths part is skipped that morning.
- A failure here never changes the price run's result or stops the other two lookups.
- Saved meals and planned meals work out their figures from saved foods, so they gain fibre as soon as their foods do.

## 9. Storage

One migration that only adds. Nothing existing is rewritten.

- Saved food: fibre per 100 g (may be empty), and when it was looked up (may be empty).
- Woolworths product: fibre per 100 g (may be empty).
- Logged entry: known fibre in grams (empty means the whole entry is not known), and the calories not known (0 by default, read only when the first is filled).
- Each food inside a logged entry: fibre per 100 g (may be empty).
- Restaurant dish: fibre (may be empty).
- Profile: the owner's own target (may be empty).

Entries logged before release have an empty fibre figure, so they read as not known with no special case.

The next free migration number on `main` is 0013. The workout planning design on the local branch `plan-workouts` also expects 0013. Whichever merges second takes the next number.

## 10. Edge cases

- Food with no calories, such as water, never adds to the unknown calories.
- A typed entry with fibre but no macros counts its fibre, and is still "logged without macros".
- A typed entry with macros but no fibre counts its macros, and its calories are without fibre.
- Confirming a planned meal, logging a portion and logging a suggestion all store both fibre figures.
- Changing amounts in a logged entry works fibre out again from that entry's own stored figures, not from the saved food.
- A page opened before the release may send a label, a suggestion or a dish without fibre. That is taken as not known, not refused.
- A past week from before the release shows the "Not enough of your food" line.
- Rounding: grams show as whole numbers on Today and Week, and to one decimal in the boxes.

## 11. Testing

- Unit: adding up and scaling for complete, partly known and not known totals; the target at 1,600, 1,900 and 2,600 kcal (25, 27 and 36 g) and with the owner's own figure; every row of the 6.1 table; the 25 kcal allowance; the half-known rule for the week.
- Sources: USDA with fibre, and without it when the AI says 0, says 3 or says nothing; the Woolworths sample page; Burger King's false zero; Nando's "<0.2"; a label with and without a fibre row, per 100 g and per serving; an AI answer with fibre empty or out of range.
- The none rule on every path: a scanned pack of milk with no fibre row, a chicken estimate linked to a Woolworths page with none, and a rescan with a blank box over a typed figure.
- Server: each logging path stores fibre; each saving rule in 6.4; the morning job's limits, its single lookup, an edit made while it runs, and a failure in one source.
- Suggestions: the same foods give the same suggestions as before.
- Browser: scan a label, type its fibre, log it and see the row change; log a food without fibre and see "at least"; set a target in Settings.
- One live check of the changed AI requests before release, within the free limit of 5 a minute.

## 12. Left to the builder

- Names of columns, types and files. I suggest one type for a food's own figures (fibre may be missing) and another for totals (known grams and unknown calories), so the compiler finds every place that must choose.
- Keeping fibre out of the list of macros that drives the suggester (`MACRO_KEYS`), or another way to leave suggestions unchanged.
- The order of the work. It ships as one release, since a half-connected fibre row would mislead.
