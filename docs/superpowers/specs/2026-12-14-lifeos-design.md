# LifeOS: design

Date: 2026-12-14
Status: approved by the owner, 2026-12-14

> Changed 2026-12-16: Strava is dropped for now and workouts are entered by hand. Everything below about Strava is kept for reference only. See `2026-12-16-lifeos-workout-estimate-design.md`.

## 1. Intent and why

LifeOS is a personal app, installed on the owner's phone from the browser (a PWA), that ties together what they eat, what it costs at the shops they use, how much they train, and whether they are on track for a fat-loss target.

The owner plans the week's meals ahead and shops once. Their current tools fail them in four places, and these set the priorities:

1. Creating a meal and its ingredients is slow.
2. Ingredients are not linked to products and prices at the shops they actually use (Checkers and Woolworths).
3. There is no forecast of where the week will land.
4. They cannot tell mid-week whether they are on track to lose 1 kg, or how much they need to correct.

Success: building a meal takes about a minute, the shopping list for the week builds itself with current prices, and at any point in the week the app says plainly "you are X kcal ahead or behind, and here is what the rest of the week needs to look like".

## 2. Goals

- **Meal builder.** Create a recipe by typing ingredients in plain words. AI turns the text into structured ingredient lines, and each line is matched to a real shop product and its nutrition. Recipes are saved and reused.
- **Week planner.** A grid of days by meal slots. Each slot holds a recipe and says which household members are eating it.
- **Shopping list.** Built from the week plan: totals per ingredient, converted to packs you can buy, priced at Checkers and Woolworths with the cheapest highlighted, plus a total for each shop.
- **Logging.** One tap to confirm a planned meal, a quick text entry for off-plan food, and a cheat-meal helper for restaurants.
- **Cheat-meal helper.** Type a restaurant (and area). AI proposes the healthiest few options with estimated kcal and macros. Confirm one to log it.
- **Exercise.** Workouts and calories burnt come in from Strava automatically, with manual entry as a fallback.
- **Forecast.** Daily and weekly energy balance against a weekly fat-loss target (default 1 kg = 7,700 kcal), showing the deficit so far, pace, the gap, and what each remaining day needs.
- **Household.** Shopping quantities cover everyone eating. Only the owner's portion is logged.

## 3. Non-goals (for this version)

- **Makro.** Dropped for now (decided 2026-12-14). Its site showed a bot check quickly and is mostly marketplace clutter. The price code must make adding a shop later a matter of adding one adapter.
- **Logins for other household members.** One account. Other household members are "eaters" with a portion size, not users. The data model should not make adding them impossible later.
- **Live prices.** Prices refresh once a day and every price shows when it was last checked.
- **Adaptive TDEE** (inferring burn from weigh-in trends). Burn comes from the formula plus logged exercise. Weigh-ins update the weight used in the formula and are shown as a trend.
- **Ordering or checkout** at the shops.
- **Native app-store apps.**
- **Barcode scanning.** A natural later addition, since products already carry barcodes, but out of v1.

## 4. Anti-goals (would make it a failure even if it works)

- **Recommending unsafe intake.** The catch-up maths must never tell the owner to eat below a safe floor. If the gap cannot be closed safely this week, the app says so and spreads the rest over the next week.
- **Logging that is slower than what they use today.** A planned meal is one tap. An off-plan entry is one line of text.
- **Prices without a date,** or stale prices shown as current.
- **Estimates presented as exact.** Restaurant items, AI-parsed foods and Strava calories without heart-rate data are labelled as estimates, with their source.
- **Sending Strava data to an AI model** (see constraints).

## 5. Constraints

- **Strava API terms** (November 2024) ban using Strava data in "artificial intelligence models or other similar applications". Strava data feeds only the forecast arithmetic and its own screens. It is never included in an AI prompt, including the AI that writes advice or summaries. If the AI needs exercise context, it gets only totals the owner logged manually, or nothing.
- **Shop sites.** Checkers and Woolworths have no public price APIs. Checkers sits behind AWS WAF bot protection. Price collection must be low-volume: only products the owner has linked, once a day, with polite request spacing. The owner should check both shops' terms of use before relying on this (open item, section 11).
- **FatSecret Platform API.** South Africa is a supported region (code ZA), but the free tiers cover the US dataset only. South African data needs a paid Premier plan, priced by quote. Not used in v1 (builder's call); revisit if a quote is cheap.
- **MyFitnessPal** has no public API open to new developers. Not used.
- **Locale.** South African English, rand (R), metric units, Africa/Johannesburg time zone. SA labels give energy in kJ. Store kJ as found, display kcal (1 kcal = 4.184 kJ), with a setting to show kJ.
- **Cost.** Near zero to run: free tiers for hosting and database, and AI usage in the range of a few rand a month.
- **Phone-first.** Every screen works one-handed on a phone. The app installs to the home screen and opens fast.

## 6. Approaches considered

| | Approach | Trade-offs |
|---|---|---|
| **A (chosen)** | Cloud web app: Next.js on Vercel, Postgres database, scheduled daily price job, Strava and AI calls on the server | The same data on phone and laptop, survives a lost phone, room for a partner later. Needs a server, but free tiers cover one user. |
| B | Phone-first: data in the phone's browser storage, a thin server only for prices, Strava and AI | Fast offline and private by default. But everything lives on one phone, with no laptop access, and backup and sharing are hard. |
| C | Supabase for login, database and functions, with a separate front end | Workable, but adds a second platform with no clear gain over A. |

The owner picked A on 2026-12-14.

## 7. How it works

### 7.1 Stack (builder's calls, stated here)

- Next.js (current stable, App Router), TypeScript in strict mode, deployed on Vercel.
- Postgres on Neon through the Vercel Marketplace. Drizzle for schema and migrations.
- Sign-in: Better Auth with a single account, Google sign-in only, limited to the owner's Google address (see `2026-12-14-lifeos-google-sign-in-design.md`). No public sign-up.
- AI: AI SDK through the Vercel AI Gateway, using a Claude model. Structured output (schemas) for parsing and matching.
- PWA: web manifest and service worker. Today's plan, today's log and the shopping list are readable offline. Only three actions queue offline: confirm or skip a planned meal, and tick a shopping line. Queued actions are idempotent and resolve by last write wins. Everything else needs a connection.
- AI models: a smaller, cheaper Claude model for parsing and matching; a larger one for the cheat-meal helper.
- Scheduled jobs: Vercel Schedules for the Strava sync fallback only. Prices are collected on the owner's PC (7.5a).

### 7.2 Screens

```
[Today]  [Week]  [Shop]  [Meals]  [Progress]        (bottom tabs; Settings from Today)
```

- **Today.** Today's balance (eaten, burnt, remaining), the planned meals with a confirm button each, "Add food" (text), "Eating out" (cheat-meal helper), and today's workouts.
- **Week.** The planner grid (Monday to Sunday by Breakfast, Lunch, Dinner, Snacks), with who is eating each slot, daily kcal and macro totals, and the week's forecast strip.
- **Shop.** The shopping list for the selected week: grouped by aisle, each line showing the pack(s) to buy, Checkers and Woolworths prices, the cheapest marked, tick boxes, an "already have" toggle, and per-shop totals.
- **Meals.** Saved recipes: create, edit, duplicate. The meal builder lives here.
- **Progress.** The weekly target tracker, a weigh-in log with a 7-day average trend line, and past weeks.
- **Settings.** Profile (sex, birth date, height, weight), goal (kg per week), macro targets, household eaters and portions, connections (Strava), units (kcal or kJ), and which shops to use.

Week forecast strip:

```
This week   target -7,700 kcal      Day 4 of 7
So far      -3,900  (pace -4,400)   500 behind
To finish   -1,270 a day for 3 days   (eat about 1,780 kcal a day)
```

### 7.3 Forecast maths

All in kcal internally.

How today, unfinished days and days logged under the minimum count is set out in `docs/superpowers/specs/2026-12-18-lifeos-one-today-design.md`, which takes precedence over the intake and projection rules below.

- **BMR** by Mifflin-St Jeor: men `10·kg + 6.25·cm - 5·age + 5`; women `10·kg + 6.25·cm - 5·age - 161`. It uses the latest weigh-in (or the profile weight) and is recalculated whenever a new weigh-in arrives.
- **Daily burn** = `BMR × 1.2` (sedentary) + net exercise kcal for that day. The 1.2 factor deliberately leaves training out so it is not counted twice.
- **Net exercise kcal** = activity kcal - (`BMR × 1.2 / 24` × activity hours). Strava's figure is gross energy for the activity, which already includes the baseline burn for that time, so the baseline share is subtracted.
- **Day boundary.** Every log entry carries a `day` field the owner can change. Entries made between 00:00 and 04:00 default to the previous day (late suppers). Days are otherwise midnight to midnight, Africa/Johannesburg.
- **Daily balance** = intake - burn. Negative is a deficit.
- **Week** runs Monday to Sunday in Africa/Johannesburg time. Weekly target deficit = goal kg × 7,700.
- **Intake for a day** (decided by the owner): planned meals count as eaten unless marked skipped or changed, plus anything else logged. Past days with planned meals the owner never confirmed are flagged "unconfirmed" on Today and Progress, so they can be corrected. A past day with no plan and no logs counts as eating exactly at the daily intake target (neutral), also flagged.
- **So far** = sum of the balances for completed days, plus today's balance to date. For today, only meals whose slot time has passed count as eaten (breakfast from 09:00, lunch from 14:00, dinner from 20:00, snacks at day end), unless confirmed earlier.
- **Pace** = weekly target × (days completed + fraction of today) / 7.
- **Gap** = pace - so far. Positive means behind.
- **Needed per remaining day** = (target - so far) / remaining days, shown both as a deficit and as an intake figure (expected burn minus the needed deficit).
- **Projected week** = so far + for each remaining day (planned intake - expected burn), where expected burn is the baseline plus any exercise already logged for that day.
- **Safety floor**: recommended intake is never below max(BMR, 1,500 kcal for men or 1,200 kcal for women). If reaching the target would need less, show the safe figure, state the shortfall, and offer to carry it into next week. The floor is shown in Settings and can be raised, not lowered.
- **Carry-over** is a single rollover: a shortfall can move into the next week only, stored as a per-week `carry_in` figure. It does not accumulate. A shortfall that would roll a second time is dropped, with a note on the Progress screen.
- **Goal limits**: the weekly goal can be set from 0.25 to 1.0 kg. Above 1% of body weight per week the app shows a warning when the goal is set.
- **Calorie and macro targets**: daily intake target = baseline burn - (weekly target / 7). Macros default to protein 2.0 g per kg of body weight, fat 0.8 g per kg, and carbs for the rest. All are editable.

### 7.4 Meal builder

1. The owner types ingredients as free text, for example "200 g chicken breast, 1 cup basmati rice, half an avocado, 1 tbsp olive oil", plus the number of portions the recipe makes.
2. AI parses the text into lines of `{ingredient name, quantity, unit}`, converting cups, tablespoons and pieces to grams or millilitres. It keeps the original text for each line.
3. Each line is matched to a **canonical ingredient** (for example "chicken breast fillet, raw"). If that ingredient already has linked products, they are used. If not, the app searches the shops and food databases, shows the top matches, and the owner confirms one. The link is remembered.
4. Nutrition per line comes from, in order: the linked Checkers product's per-100 g values; for generic whole foods (raw meat, rice, vegetables, oils), USDA FoodData Central, which is free and whose values for unbranded foods hold anywhere; Open Food Facts by barcode; AI estimate (labelled). Nutrition is stored on the canonical ingredient once confirmed, so it is fetched once, not on every use.
5. The recipe shows totals and per-portion kcal and macros. The owner can fix any line with a search.

### 7.5 Ingredients, products and prices

- **Canonical ingredient** is what recipes refer to. It holds nutrition per 100 g and a default unit.
- **Product** is a shop item: shop, shop product ID, barcode(s), name, pack size and unit, current price, promo price and old price, last checked time, and nutrition per 100 g if the shop provides it.
- Each canonical ingredient links to zero or more products per shop. Barcodes are used to match the same product across shops.
- Spike findings (2026-12-14, via a real browser): Checkers search returns price, barcode and per-100 g nutrition per product. Woolworths search returns price, specials (old price) and IDs that are usually barcodes, but no nutrition.
- Each shop is one adapter behind a common interface (`search(query)`, `getPrices(productIds)`, `getCategory(categoryId)`), so a shop can be added or removed independently.

### 7.5a Price collector (runs on the owner's PC)

Decided by the owner: price collection runs as a script on a home PC, not in the cloud, because shop bot filters commonly block cloud servers and a real browser on a home connection is what the shops expect.

- **Where it lives.** In the same GitHub repository as the app, as its own package (`apps/price-collector`), so it can be installed on any Windows PC from a fresh clone. The repository is private.
- **Install.** Clone the repo, run one command (for example `pnpm collector:install`). It installs dependencies and Playwright's Chromium, asks for the app URL and the collector key (or reads them from `apps/price-collector/.env`), and registers a Windows Task Scheduler task. `pnpm collector:uninstall` removes the task. A README in the package covers this step by step.
- **Schedule.** Daily at 06:00, with "run as soon as possible after a missed start" so a PC that was asleep catches up when it wakes. It can also be run by hand (`pnpm collector:run`).
- **Daily run.** Asks the app (authenticated API) which products need prices, looks each up in headless Chromium a few seconds apart, and posts the results back. It also works through the queue of searches requested from the phone (below).
- **Weekly catalogue run.** Saves the grocery categories chosen in Settings (for example meat, dairy, produce, pantry) per shop: name, barcode, pack size, price, and nutrition where given. Phone searches in the meal builder query this saved catalogue in the database, so they are instant and never hit the shops from the cloud.
- **Search queue.** A phone search with no good catalogue match can be sent to the queue. The next collector run fills it in, and the app shows it as pending until then.
- **Authentication.** A long random collector key, set in the app's Settings and stored hashed on the server, sent as a bearer token. It is never committed to the repo. `.env.example` lists the variables with placeholders.
- **Politeness and blocks.** The collector obeys each shop's robots.txt. Woolworths' robots.txt disallows `/*searchterm` (its search page) but allows product pages and publishes a sitemap, so the Woolworths adapter builds its catalogue from the sitemap and product pages, not the search page. If a shop returns a block page (403 or a bot check), the collector stops for that shop for the day, records it, and never retries with workarounds. On 2026-12-14 Checkers began returning CloudFront 403 "Request blocked" pages to the headless browser on the owner's PC after a few test runs, so a Checkers block is a live risk.
- **Manual fallback.** If a shop's collection is blocked, prices for that shop come from the owner: the Shop screen lets the owner type or confirm a price when ticking a line, and that becomes the last known price (dated).
- **Failures.** A failed lookup keeps the last price. Prices older than 3 days are marked stale. Settings shows the collector's last successful run and any errors. If no run has happened for 3 days, the Shop screen says so.
- **Portability.** The adapters are plain TypeScript with no Windows-specific code, so the same collector can later run in the cloud (if the shops turn out to allow it) or on another OS with a different scheduler.

### 7.5b Repository layout

A pnpm workspace in one GitHub repository: `apps/web` (the Next.js app), `apps/price-collector` (the PC script), and `packages/shops` (the shop adapters and shared types, used by both).

### 7.6 Shopping list

- Built per planned week: for each slot, the recipe is scaled by the sum of the eaters' portion factors over the recipe's portions, and ingredient quantities are summed across the week.
- Each ingredient total is converted to packs: the cheapest combination of available pack sizes that covers the quantity, per shop.
- Each line shows packs and price at each shop, with the cheapest marked. The footer shows a total if bought all at Checkers, all at Woolworths, or split cheapest-per-item, so the owner can judge whether a second trip is worth it.
- Lines can be ticked off, marked "already have" (excluded from totals), or switched to a different product.
- Rebuilding the list after plan changes keeps ticks and "already have" marks for unchanged ingredients.

### 7.7 Logging

- **Planned meal:** one tap logs the owner's portion of that recipe. Swiping or long-pressing allows changing the portion or marking it skipped.
- **Off-plan food:** one line of text. AI parses it the same way as the meal builder, the owner confirms, and it is logged.
- **Cheat meal:** the owner types the restaurant (and area if useful). The server finds the menu and any published nutrition (many SA chains publish theirs) with the AI provider's web search tool through the AI Gateway (pay per search; a handful a week costs cents). AI returns the three healthiest reasonable options with estimated kcal and macros, the source, and a confidence label. It also shows how each option would change today's and this week's balance. Confirm logs it as an estimate. The AI prompt includes the owner's remaining kcal and macros for the day from food only, never Strava data.
- Every log entry can be edited or deleted.

### 7.8 Exercise (Strava)

- OAuth connection in Settings. New activities arrive via Strava's webhook, with a daily sync as a fallback.
- Calories come from Strava's activity calories. If missing, estimate from activity type, duration and body weight using MET values, labelled as an estimate. The owner can edit any figure.
- Manual workout entry for anything not on Strava.
- Strava data is stored in its own tables and used only by the forecast and exercise screens.

### 7.9 Household

- Eaters are listed in Settings, each with a name and portion factor (owner 1.0 by default).
- Each planner slot has an eater set, defaulting to everyone. The shopping list scales by the slot's eaters. Only the owner's portion is logged.

### 7.10 Data model (outline)

`user`, `profile` (sex, birth date, height, goal, macro targets, floor), `weigh_in`, `eater`, `canonical_ingredient`, `product`, `ingredient_product_link`, `price_history`, `recipe`, `recipe_line` (raw text, ingredient, quantity, unit, grams), `plan_week`, `plan_slot` (day, slot, recipe, eaters), `shopping_list`, `shopping_line` (ingredient, chosen product, packs, ticked, already have), `food_log` (source: planned, text, cheat; kcal, macros, estimate flag, source note), `strava_connection`, `strava_activity`, `manual_workout`.

### 7.11 Build order (proposed)

1. Skeleton: app, sign-in, PWA install, profile and goal, weigh-ins, the forecast engine with manual food and workout entries. Delivers frustrations 3 and 4 early.
2. Meal builder: AI parsing, canonical ingredients, nutrition sources.
3. Week planner, household eaters, one-tap logging.
4. Shop adapters (Checkers, Woolworths), the PC price collector, the saved catalogue, shopping list.
5. Strava connection.
6. Cheat-meal helper.

## 8. Decided by the owner

- PWA on the phone, approach A (cloud app).
- Prices refreshed daily is acceptable.
- Restaurant calories as estimates are acceptable. The owner suggested FatSecret and MyFitnessPal as sources; neither is usable free for SA data (see constraints).
- Forecast from a scientific BMR formula using weight, height, age and sex.
- Plans the week ahead and shops once.
- Flexible for one person or a household.
- Exercise from Strava's API.
- Makro dropped for now.
- Price collection runs as a script on the owner's PC, kept in the project's GitHub repo so it can be installed on another PC later.
- In the forecast, planned meals count as eaten unless marked skipped.

## 9. Builder's calls already made (owner can override)

- Mifflin-St Jeor at the sedentary level plus logged exercise.
- Week runs Monday to Sunday.
- Safety floor of max(BMR, 1,500 kcal for men or 1,200 kcal for women).
- Default macros: protein 2.0 g/kg, fat 0.8 g/kg, carbs for the rest.
- One account; other household members as portion factors.
- Strava data kept out of all AI calls.
- Nutrition source order: Checkers product, USDA FoodData Central (generic foods), Open Food Facts, AI estimate. FatSecret left out of v1.
- The collector respects each shop's robots.txt, backs off on any block, and uses product pages and sitemaps rather than search where robots.txt disallows search.
- Display kcal by default with a kJ option.
- Stack as listed in 7.1.
- Strava calories counted net of the baseline burn for the activity's duration.
- Entries between 00:00 and 04:00 default to the previous day.
- Carry-over rolls once, never accumulates; weekly goal limited to 0.25 to 1.0 kg.
- USDA FoodData Central added as a nutrition source for generic whole foods.
- Offline queue limited to confirm, skip and tick, last write wins.
- Web search for restaurant menus through the AI provider's search tool.
- A day with no plan and no logs counts as eating at target, flagged.
- Today's planned meals count from fixed slot times (breakfast 09:00, lunch 14:00, dinner 20:00) unless confirmed earlier.
- Weekly catalogue of chosen grocery categories, so phone searches never hit the shops from the cloud.
- pnpm workspace with `apps/web`, `apps/price-collector` and `packages/shops`; private GitHub repository.

## 10. Left to the builder

Component structure, the exact schema, AI prompt wording, model choice within Claude, test strategy, the pack-size optimiser algorithm, aisle grouping, offline queue mechanics, styling within the phone-first constraint.

## 11. Open items

1. **Shop terms of use (checked 2026-12-14, unresolved).** Checkers' terms and robots.txt could not be read: every request returned 403, both from the web and from the owner's PC. Woolworths' robots.txt was read (see 7.5a); its terms page loads its text by script and the automated-access wording was not found. The owner should read both shops' website terms in a normal browser before build step 4.
2. **Checkers block.** Checkers started blocking the headless browser on the owner's PC during testing. Whether this is temporary, and whether a normal desktop browser on that PC still loads checkers.co.za, should be checked before build step 4. If Checkers stays blocked, Checkers runs on the manual fallback and the Checkers nutrition source is lost, leaving USDA and Open Food Facts.
3. **Accounts the owner provides when the build reaches them:** GitHub (repository; the GitHub CLI is not installed on this PC), Vercel (CLI signed in, version 65.11.0, upgrade advised), Neon (through Vercel), Vercel AI Gateway, Strava API application. Not needed before build step 1's sign-in and database work.
