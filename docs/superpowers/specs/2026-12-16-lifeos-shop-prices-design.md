# LifeOS: shopping list with Woolworths prices (plan 4) design

Date: 2026-12-16
Status: approved by the owner, 2026-12-16
Parent design: `2026-12-14-lifeos-design.md` (sections 7.2, 7.5, 7.5a, 7.5b, 7.6, 7.7 and 11). Where this document differs from the parent, this document wins for plan 4. In particular, plan 4 has no price collector on the owner's PC and no Checkers.

## 1. Intent and why

The owner plans the week and shops once. Plans 1 to 3 give the forecast, the meal builder and the week plan, but the shopping is still done from memory, with no idea what the week will cost. The parent design's second frustration is still open: ingredients are not linked to products and prices at the shops the owner uses.

Plan 4 turns the week plan into a shopping list priced at Woolworths, with product details and prices fetched automatically each morning by the app itself, with no PC involved. Linked Woolworths products also bring their pack label nutrition, replacing AI estimates.

Success: on Sunday evening, after planning the week, the Shop tab shows every ingredient as Woolworths packs to buy, with prices dated that morning and a total for the trip. Linking an ingredient to its product is a one-time tap. During the shop the owner ticks lines off, with or without signal.

## 2. Goals

- **Shop tab.** A new bottom tab: the shopping list for a chosen week, grouped by aisle, each line showing the quantity needed, the Woolworths packs to buy and their price, a tick box and an "already have" toggle, with a total at the bottom.
- **Product linking.** Each ingredient links to one or more Woolworths products. The first time an ingredient needs one, the app suggests the closest matches and the owner taps one.
- **Automatic prices.** A daily job on Vercel refreshes the price of every linked product from Woolworths' public pages.
- **Typed prices.** The owner can type a price for any linked product; it becomes the latest price, dated, until the next automatic refresh.
- **Pack label nutrition.** A linked product's nutrition table replaces an AI estimate on the ingredient.
- **Price status in Settings.** When prices were last refreshed, and the last block or error.
- **Offline queue.** Ticking, "already have", Confirm and Skip work offline and sync when the connection returns (moved here from plan 3).

## 3. Non-goals (plan 4)

- **Checkers, Pick n Pay, Makro or any other shop.** Decided by the owner on 2026-12-16: Woolworths only for v1. Checkers' terms forbid automated access without written consent (clause 29.4) and Checkers refuses requests from cloud servers. The data model and the shop adapter keep adding a shop later to one adapter and one enum value.
- **A price collector on the owner's PC.** Dropped with Checkers; Woolworths serves its public pages to plain server requests.
- **Price comparison between shops.** One shop, so one total.
- **Ordering, carts, checkout, or signing in to any shop account.**
- **Getting past a block.** If Woolworths returns a block page, a bot check or a 403, the job stops for the day, records it, and tries again the next day. It never disguises itself, rotates addresses or solves challenges.
- **Bonus-buy maths** ("buy any 2 for R220"). A product on special shows the special and the old price; the pack optimiser uses the single-item price.
- **Open Food Facts.** Woolworths product pages carry their own nutrition table, so plan 4 does not add Open Food Facts (builder's call; revisit if many linked products lack a table).
- **Price history charts.** History is stored but not charted.
- **Strava** (plan 5) and the cheat-meal helper (plan 6).

## 4. Anti-goals

- **Prices without a date, or stale prices shown as current** (parent 4).
- **A list that is wrong without saying so.** A recipe line with no ingredient or no grams, a cooked line with no raw weight, or an ingredient with no linked product appears as such, never silently left out.
- **Hammering Woolworths.** One request at a time, several seconds apart, only for what the owner needs: one daily refresh plus small on-demand lookups when linking, each cached.
- **Republishing Woolworths' content.** Prices and product details stay private to the owner's account.
- **A shopping trip that needs signal.** The list reads offline and ticks queue offline.

## 5. Constraints

- Everything from the parent design still holds: phone-first at 360 px, South African English, kcal by default with kJ, Africa/Johannesburg days, Monday to Sunday weeks, AI calls never carry Strava data.
- **Woolworths terms of use.** The General Terms allow use "for your own personal, non-commercial, shopping and information purposes only" and prohibit unauthorised copying or distribution of site content. Plan 4 uses Woolworths' public pages for the owner's own shopping and never shows them to anyone else.
- **Woolworths robots.txt** (read 2026-12-16) disallows `/*searchterm`, `/*sort_by`, `/*sort_order`, `/*page=`, tracking parameters, and account, cart and checkout paths, and declares the sitemap `https://content.woolworthsstatic.co.za/sitemap/index.xml`. The app obeys it: no search pages and no page numbers. It reads robots.txt at the start of each daily run and stops if the paths it uses become disallowed.
- **Verified on 2026-12-16** with plain HTTP requests (no browser):
  - The food sitemap (`.../sitemap/food.xml`) lists 1,939 food category pages, no single products.
  - A category page (for example `/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats`) returns status 200 with a `window.__INITIAL_STATE__` JSON block. `plpReducer.data.response.results[].data` holds per product: `id` (the barcode, for example `6009101343263`), `description` (name with pack size, for example "Rolled Oats 1 kg"), `brand`, prices `p10`, `p30` and `p60` (all 47.99 in the sample), was-price fields `p10_wp`, `p30_wp` and `p60_wp` (0 when not on special), `url` (the product page path) and `image_url`. `total_num_results` was 36 with 24 returned; further results need the `page` parameter, which robots.txt disallows, so only each category's first 24 products (by relevance) are reachable from it.
  - A product page (for example `/prod/Food/Pantry/Breakfast-Cereals-Bars/Porridge-Oats/Rolled-Oats-1-kg/_/A-6009101343263`) returns status 200 with `pdp.productInfo.multiAttributes`: entries of `type` `NUTRITIONAL` with `text` (Energy, Protein, ...), `element1` (per 100 g, for example 1531 for Energy, 12.7 for Protein), `element2` (per serving) and `element3` (unit, `kJ`, `g`, `mg`). Product pages are allowed by robots.txt.
  - The same pages also loaded from Anthropic's cloud fetchers (2026-12-16). Whether Woolworths serves Vercel's servers the same way is checked in the build's first deployed step; if it does not, plan 4 falls back to typed prices and the owner is told.
- Saved samples for tests are in `docs/superpowers/specs/fixtures/2026-12-16-shop-samples/` (section 10).
- Builds on what exists: `ingredient` (nutrition per 100 g, `source` of `usda`, `estimate` or `label`, `kind` generic or packaged, raw or cooked state), `recipe_line` (grams per line, ingredient link), `plan_item` with eaters and portion factors, `recipe.portions`, the AI Gateway (`google/gemini-2.5-flash-lite`), the service worker's readable pages, migrations applied in the Vercel build.

## 6. Approaches considered

| | Approach | Trade-offs |
|---|---|---|
| A0 | Shopping list with typed prices only | Simple and risk-free, but the owner types 20 to 30 prices a week. |
| H | Hey Shoppa MCP (GoSeamless) as the price source | Covers three shops without our own fetching. Rejected by the owner: they want their own; its terms are silent on app use. |
| P | Price collector on the owner's PC for Checkers Sixty60 and Woolworths | Both shops and a home connection. Needs the PC on; Checkers' terms (clause 29.4) forbid it without consent. Explored and dropped on 2026-12-16. |
| **W (chosen)** | Woolworths only, fetched by the app on Vercel: a daily scheduled refresh plus on-demand lookups when linking; typed prices as the fallback | No PC, no extra package, instant linking, and the Woolworths terms fit personal use. One shop only; depends on Woolworths serving Vercel's servers. |

Owner decisions on 2026-12-16: the shop list layout and the linking flow as sketched ("looks right"); prices should arrive without typing; no PC dependency; "Lets just go with Woolworths then for V1".

## 7. How it works

### 7.1 Shopping list (Shop tab)

Bottom tabs become **Today, Week, Shop, Meals, Progress** (parent 7.2 order).

The list is worked out live from the week plan each time it is opened, like the Week tab; only the owner's marks are stored.

- **Which meals count:** every planned meal in the chosen Monday to Sunday week that is not skipped, whoever eats it, confirmed or not, past days included, because the owner shops once for the whole week (builder's call).
- **Quantity per line:** for each planned meal, each recipe line's grams times (sum of that meal's eaters' portion factors divided by the recipe's portions), summed by ingredient across the week.
- **Not priceable:** recipe lines with no ingredient link or no grams are listed under "Not on the list" with their typed text and the meal they come from.
- **Cooked lines** (builder's call): recipes often state cooked weights ("300 g cooked rice"), but the shop sells it raw or dry. A cooked ingredient can be tied to its raw ingredient with a yield ("100 g cooked comes from 35 g raw"). The list converts the cooked grams to raw grams and merges them into the raw ingredient's line. The first time a cooked ingredient appears, it sits under "Not on the list" with "Set raw weight": the owner picks the raw ingredient (suggested by name) and confirms a yield, pre-filled by one AI call and editable. It is remembered after that. A cooked ingredient with no raw counterpart (a ready meal sold cooked) can be marked "bought as is" and is priced like any other ingredient.
- **Packs:** from the ingredient's linked products, the cheapest combination of packs that covers the quantity (any mix of the linked pack sizes; overshoot allowed). Pack size comes from the product name ("1 kg", "500 g", "6 x 330 ml", "18s"). Products sold by weight with an average or per-kg price are priced by weight and shown as "about", since the till charges the actual weight (the build captures such a product as a fixture first).
- **Count packs:** a pack counted in items (eggs) against a line in grams uses the ingredient's grams per item, taken from recipe lines that state a count; if none is known, the line shows "Set grams per item".
- **Line display:** ingredient name and total quantity; packs ("2 × 1 kg"), price, the date the price was checked when it is not today's, and "special" with the old price when on special. An ingredient with no linked product shows "Pick a product >".
- **Marks:** tick (bought) and "already have", stored per week and ingredient, so they survive plan changes for unchanged ingredients (parent 7.6). "Already have" lines drop out of the total and sink to the bottom. Ticked lines stay in the total, because the total is what the trip costs (builder's call).
- **Total:** the sum of priced lines, saying how many lines are not priced ("3 lines not priced").
- **Grouping:** by aisle, from the product's Woolworths category (builder's call on the grouping map), otherwise "Other".
- **Week choice:** the current week by default, with the same previous and next week controls as the Week tab.
- **Empty states:** no meals planned this week ("Plan meals on the Week tab first" with a link). Prices not refreshed for more than 3 days: "Prices last updated <date>" in the warning colour.

Sketch (360 px):

```
Shop    21 to 27 Dec              Woolworths prices 06:04 today
Breakfast and cereals
Rolled oats                                       1.2 kg
  2 × Rolled Oats 1 kg                          R 95.98
  [ ] bought   [ ] already have
Meat
Chicken breast fillets                            1.6 kg
  Pick a product >
...
Not on the list (2)
Total R1,410 · 3 lines not priced
```

### 7.2 Product linking

- Tapping "Pick a product" on a line, or the product name to change it, opens a picker for that ingredient. The Shop tab is the only way in; plan 4 adds no ingredient pages to the Meals tab (builder's call).
- **Finding candidates:** the app picks the likely Woolworths food categories for the ingredient by word match against the category names from the sitemap (for example "oats" matching "porridge-oats"). If word match finds nothing, one AI call picks up to three categories from the list (builder's call). The app fetches those category pages (first page only, cached for 24 hours, one at a time) and shows the products, best name matches first, each with name, pack size, price and date.
- **Paste a link:** if the product is not among them (for example beyond a category's first 24), the owner can paste a Woolworths product link from their browser; the app fetches that product page and offers it.
- The owner taps a product to link it. An ingredient may link several products (pack sizes); one is preferred for display; the pack optimiser considers all of them.
- **On linking**, the app fetches the product's page once for its nutrition table (7.4).
- **Unlinking** or changing the preferred product is in the same picker.
- Offline, the picker is disabled with the existing "You're offline" note.

### 7.3 Prices

- Each product has a current price (cents), an old price when on special, an on-special flag, when it was last checked, and whether the price came from Woolworths or was typed. Which of `p10`, `p30` and `p60` is the online price is checked during the build; the sample had all three equal.
- Every price change writes a history row (product, price, old price, special flag, checked at, source).
- **Daily refresh:** a Vercel scheduled job at 06:00 Africa/Johannesburg reads robots.txt, then fetches the category pages that hold linked products (first page only), 3 to 6 seconds apart, and updates prices. A linked product not found on its category's first page is refreshed from its product page. The job keeps within the function's time limit (batches or follow-on runs are the builder's call). It also refreshes the sitemap's category list once a week.
- **Typed price:** the owner can tap a price to type a new one; it becomes the current price with today's date and source "typed", until the next refresh finds the product.
- **Old prices:** a price older than 3 days (Woolworths) or 14 days (typed) shows its date in the warning colour with "check price" (builder's call on 14).
- **Not found:** a linked product the refresh cannot find keeps its last price and gets marked "not seen since <date>".
- **Blocks:** a 403, a block page or a challenge stops the run, records "blocked" with the time in Settings, and the next attempt is the next day's run. On-demand lookups during a block show "Woolworths isn't answering right now" and offer typed prices.
- **Identification:** requests use an honest user agent naming the app as a personal price check (no owner details), and no cookies or browser emulation.

### 7.4 Pack label nutrition

- On linking, the app reads the product page's `NUTRITIONAL` rows: Energy (kJ, converted to kcal), Protein, Carbohydrate and Fat, per 100 g (`element1`). A table without all four is ignored. Values given per 100 ml count as per 100 g (builder's call).
- If the ingredient's nutrition source is `estimate`, the first linked product with a table gives the ingredient its values; its source becomes `product` and the ingredient records which product they came from. If the source is `usda`, `label` or already `product`, each linked product with a table shows "Use pack label values" as a one-tap option instead (builder's call).
- Changing the preferred product, or unlinking the product the values came from, leaves the ingredient's values as they are; the record of which product they came from is cleared on unlink. There is no going back to the earlier AI estimate.
- Changing an ingredient's nutrition changes the kcal of meals still planned but never of meals already logged (plan 3 anti-goal).
- Nutrition is re-read from the product page at most once every 30 days per linked product (builder's call).

### 7.5 Settings

- A **Prices** section: when Woolworths prices were last refreshed, how many products were priced and not found, and the last block or error with its time.

### 7.6 Offline

- `/shop` joins the service worker's readable pages, with the same same-week fallback as `/week`.
- Offline, ticking and "already have" on the Shop tab, and Confirm and Skip on Today, are saved in a queue on the phone and applied when the connection returns, in order, last write wins (parent 9). The line shows a small "waiting to sync" mark until then.
- Everything else (planning, linking, typing prices) stays disabled offline with the existing note.
- Confirm stays idempotent, so a queued Confirm for a meal already confirmed logs nothing new (plan 3 7.3).

### 7.7 Data model (additions)

- `shop` enum: `woolworths` (more later).
- `product`: shop, shop product id (unique per shop; the barcode for Woolworths), name, brand, pack amount and pack unit (`g`, `ml`, `each`), sold-by-weight flag, current price and old price in cents, on special, checked at, price source (`shop`, `typed`), not seen since, category path, product page path, image link, nutrition per 100 g, nutrition checked at. Shared catalogue, not per user (builder's call; the app has one owner).
- `price_history`: product, price, old price, on special, checked at, source.
- `ingredient_product`: user, ingredient, product, preferred. Unique on ingredient plus product.
- `shop_mark`: user, week start, ingredient, ticked, already have, updated at. Unique on user, week and ingredient.
- `price_run`: kind (daily, lookup), started, finished, counts, outcome (ok, blocked, error), message.
- `shop_category`: shop, path, display name, last fetched, cached result (for the 24-hour cache).
- `ingredient` gains: the product its nutrition came from (nullable), the raw ingredient and yield for a cooked ingredient (nullable), "bought as is", and grams per item (nullable).
- `nutrition_source` gains `product`.

All additive, applied by the existing migrate-on-deploy step.

## 8. Edge cases the tests should pin

- A planned meal eaten by two people at factors 1.0 and 0.5 from a 4-portion recipe adds 0.375 of each line's grams.
- A skipped meal adds nothing; a confirmed meal still counts.
- The same ingredient from three meals appears once with the summed quantity.
- 300 g of cooked rice with a yield of 35 g raw per 100 g cooked adds 105 g to the raw rice line; a cooked ingredient with no raw link and not "bought as is" sits under "Not on the list" with "Set raw weight".
- A recipe line with no grams or no ingredient appears under "Not on the list", not in the total.
- Pack choice: 1.2 kg needed with 500 g at R30 and 1 kg at R50 linked picks 500 g + 1 kg at R80 (cheaper than 3 × 500 g at R90 or 2 × 1 kg at R100).
- Pack sizes parse from "Rolled Oats 1 kg", "Still Water 6 x 500 ml", "Large Free Range Eggs 18s"; a name with no size leaves the product usable but unpriced in packs, with "Set pack size".
- An 18-egg pack against 120 g of egg with 50 g per egg needs one pack; with no grams per item known the line shows "Set grams per item".
- "Already have" removes a line from the total; ticked lines stay in it; lines with no price count in "not priced".
- Plan changes keep ticks and "already have" for ingredients still on the list.
- A typed price is replaced by the next refresh; a 15-day-old typed price and a 4-day-old fetched price both show "check price".
- Category page parsing against the saved sample: 8 products (trimmed from 24) with barcode ids; Rolled Oats 1 kg at 47.99, not on special; a was-price above zero marks a special.
- Product page parsing against the saved sample: Energy 1531 kJ (366 kcal), Protein 12.7 g per 100 g.
- The refresh stops at the first block and records it; an ingredient with source `estimate` takes label values on linking; one with source `usda` does not without the owner's tap.
- A path that robots.txt disallows (for example one containing `page=`) is never requested.
- Offline ticks and confirms sync in order when back online; a confirm of an already confirmed meal logs nothing new.

## 9. Builder's calls (owner can override)

- 06:00 Johannesburg daily refresh; category list refreshed weekly; nutrition re-read at most every 30 days.
- 3 to 6 seconds between Woolworths requests; category results cached for 24 hours.
- 14 days before a typed price is marked old (fetched prices: 3 days, parent 7.5a).
- 1 ml counts as 1 g.
- Bonus buys ignored; single-item price used.
- Product catalogue shared rather than per user.
- AI used only to pick Woolworths categories when word matching fails, and to pre-fill cooked-to-raw yields.
- Confirmed meals count towards the shopping list.
- Ticked lines stay in the total.
- Product picker reached from the Shop tab only.
- No Open Food Facts.

## 10. Left to the builder

Schema details and names, the scheduled job's wiring (Vercel Schedules, per the current Vercel docs), how the daily run stays inside the function time limit, the pack optimiser algorithm, pack-size parsing rules, the word-matching ranking, the aisle grouping map, how the offline queue is stored on the phone, component structure, and test strategy (parsers tested against saved fixtures, never against the live site in CI).

**Saved samples.** `docs/superpowers/specs/fixtures/2026-12-16-shop-samples/` holds, from 2026-12-16: `woolworths-category-state.json` (trimmed `plpReducer.data.response` of the Porridge & Oats category, with the request block showing the page size of 24), `woolworths-product-state.json` (the `pdp` block of the Rolled Oats 1 kg page, including its nutrition rows), `woolworths-category-porridge-oats.txt` (the page's visible text) and `woolworths-robots.txt`. The build adds fixtures for a product on special, a product sold by weight and a count pack before writing those parsers.

## 11. Open items

1. **Woolworths from Vercel.** Verified from a home connection and from Anthropic's cloud fetchers, not yet from Vercel. Checked in the first deployed step; if blocked, plan 4 ships with typed prices only and the owner decides what next.
2. **Which price field is the online price** (`p10`, `p30` or `p60`). Checked against the website during the build with a product whose fields differ.
3. **Checkers later.** If Checkers grants written consent (draft email given to the owner on 2026-12-16), a Checkers adapter can be added; its requests would need to come from somewhere Checkers accepts.
