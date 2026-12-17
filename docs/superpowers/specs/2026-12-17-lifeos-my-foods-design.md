# LifeOS: My foods, and scanning cupboard labels ahead of time

Date: 2026-12-17
Status: draft for the owner's approval.

## Why

The owner wants to scan the nutrition labels of the packets in their cupboard ahead of time, without eating anything, so that later the AI uses those exact figures and serving sizes when they type or photograph what they ate. Today a label is saved only when some of it is logged, its serving size is thrown away, and there is no screen that shows the foods LifeOS has saved.

## What the owner asked for

- Scan a packet's label and **save it to their own foods** without logging it.
- A **My foods list** (chosen over a quiet "scan and save" button) so a bad read can be spotted and fixed after a cupboard session.
- The list shows **every saved food**, with foods from a packet marked **label**, and a search box.
- **The AI is given each food's serving** in the list of saved foods it already gets, and works out the grams itself (approach A below).

## How it works today (what this builds on)

- Every food the owner has used is a row in `ingredient` (per user): name, state (raw, cooked or not applicable), per 100 g figures, source (`usda`, `estimate`, `label`, `product`), kind (`generic`, `packaged`). Rows are unique on (user, normalised name, state).
- Logging a label on Today calls `saveLabelFood` (`apps/web/src/server/ingredients.ts`), which upserts a `packaged`, `label` row. If a USDA row of that name exists it saves "<name> (pack)" so the USDA food stays intact.
- Typing what was eaten (`parse`), parsing a recipe, and reading a photo (`readPhoto`) all send the AI the saved list via `formatSaved` in `apps/web/src/server/meal-ai.ts`, as `- id <id>: <name> (<state>)`. The AI already turns "2 eggs" into grams.
- Meals (recipes) work out their figures live from their ingredients' per 100 g figures, so a corrected food corrects every meal that uses it. Food log entries store their own totals, so history never changes.
- `gramsPerItem` on `ingredient` is the weight of one bought item, used by the Shop list. It is not a serving and must not be reused for one.
- The label reading (`LabelReading`) already has `servingG` but no serving name.

## Goals

- A cupboard session runs smoothly: Scan, check, Save, Scan the next one, with no amounts to fill in.
- Later, "2 Weet-Bix", "a tub of the Greek yoghurt" or a photo of breakfast picks up the saved food and its serving, with no extra AI calls.
- After a session the owner can glance down one list and spot a figure that looks wrong.

## Non-goals

- No barcode scanning and no product database lookup.
- No photos of the front of a packet. Only the nutrition label is read.
- No sharing of foods between household members (foods stay per user, as now).
- No change to how past log entries are stored.
- No changing a food's state (raw, cooked, not applicable) from My foods.

## Anti-goals (this fails even if it works)

- A saved figure wrong by about 4.2 times because kJ was read as kcal. The existing kJ checks (`labelPer100g` needs-check, `checkLabel`) apply to saving exactly as to logging.
- A scan quietly overwriting a different food. A scan only updates a food with the same name and state, which is the existing upsert rule.
- A kJ owner shown kcal anywhere on these screens.
- More AI calls than now: a scan is one call; typing and photo logging stay at their current counts.
- A deleted food breaking a meal.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **Chosen by the owner** | **A. Give the AI each food's serving.** The saved list line becomes, for example, `- id <id>: Weet-Bix (na), serving 45 g (2 biscuits)`, and the AI works out the grams. | One prompt change, no extra calls, and every line still shows its grams for the owner to correct. Relies on the AI's arithmetic with numbers it is handed, which it already does for eggs. |
| | B. The AI returns a count of servings and the app multiplies. | Exact maths, but changes the parsed line format that every typing, photo and recipe path uses. Much larger for a rare failure. |
| | (Rejected earlier) A quiet "Scan a label" button with no list. | Least to build, but a misread packet would only show up later in a log. |

## The design

### Data

Two new nullable columns on `ingredient`, added by a drizzle migration (`apps/web/drizzle/0007_*.sql`); no existing data changes:

- `serving_g` (double precision): grams (or ml, treated as grams) in one serving.
- `serving_name` (text, up to 40 characters): what one serving is called on the pack, such as "2 biscuits", "1 bar", "1 tub".

`LabelReading` gains `servingName: string | null`. The photo prompt asks for the printed serving description in a few words, or null. Validation: `serving_g` above 0 and up to 5,000; `serving_name` trimmed, 1 to 40 characters, or empty for none. A serving name without serving grams is not saved.

### Where it lives

- The Meals page header gets a **My foods** link next to **New meal**.
- `/meals/foods`: the list. `/meals/foods/[id]`: one food, to change or delete.

### The list (`/meals/foods`)

```
My foods                     [Scan a label]
[ Search foods                           ]
────────────────────────────────────────────
Jungle Oats             1,580 kJ   label
  per 100 g · serving 40 g
Rice (cooked)             545 kJ
  per 100 g
Weet-Bix                1,490 kJ   label
  per 100 g · serving 2 biscuits, 45 g
```

- Every `ingredient` row of the owner, sorted A to Z by name. State shows after the name when it is not "not applicable": "Rice (cooked)".
- Energy per 100 g in the owner's unit. A **label** badge for source `label`. Builder's call for `product` (a shop pack label from plan 4) and `estimate` badges, keeping the badge style of the rest of the app (the "estimate" badge on Meals).
- The search box is always shown and filters by name, the same way the Meals filter works.
- Each row links to its food page.
- Empty list: "No foods yet. Scan a label, or log food and LifeOS saves what it works out."
- After a save, the list opens with a "Saved <name>." status line at the top and that food shown first in a "Just saved" panel, so a cupboard session can see each packet land.

### Scanning (`Scan a label`)

- The button opens the camera through the same hidden file input, shrink step (`shrinkPhoto`) and size checks as Snap a photo on Today.
- One server action reads it with the existing `readPhoto` (one AI call, no note), told this is a label scan so the AI answers "none" rather than reading a plate as a meal. Only a label reading is accepted here:
  - a label: the label screen opens in **save mode** (below);
  - a meal or nothing: "Couldn't see a nutrition label in that photo. Try again closer to the label." and the list stays as it was.
- The same rate-limit and failure messages as Today. If the gateway's busy response can be told apart, say "Too many scans in a minute. Wait a moment and try again." The free tier allows about 5 AI requests a minute, so a fast cupboard session will hit it; this message is how the owner learns to pace.
- Disabled offline with "Needs a connection", as on Today.

### The label screen in save mode

The existing `LabelFood` component gains a save mode rather than a new screen:

- Shows: name, the per 100 g line with **Change figures**, and the check message when `needsCheck`, all exactly as now.
- Adds: **Serving size (g)** and **Serving name** fields, filled from the reading. Both optional.
- Hides: servings, grams and total.
- Buttons: **Cancel** (back to the list, nothing saved) and **Save**.
- Save calls `saveLabelFood` (extended to take the serving) and goes back to the list. The same "(pack)" rule applies. Saving the same packet twice updates the one food.

Logging a label from Today also saves the serving size and name from the reading, so a food logged from Today gets them too. Today's label screen does not gain serving fields; the serving shown there ("1 serving = 45 g") is what is saved.

### One food (`/meals/foods/[id]`)

- Fields: name; energy per 100 g in the owner's unit; protein, carbs, fat per 100 g; serving size (g); serving name. State is shown, not editable.
- **Save**: the figures are checked with `checkLabel` and the same unit-aware messages as the label screen (`labelProblem`). Changed figures set source to `label`, kind to `packaged` and clear `usdaFdcId`, matching what "Change figures" on a logged line does today (`applyLabel`). A save with only the name or serving changed keeps the source.
- Renaming to a name (and state) the owner already has: "You already have a food called <name>." on the name field.
- **Delete**: allowed only when no meal uses the food. Otherwise the button is replaced by "Used in <meal>, <meal>. Remove it from those meals first.", with the meals named (up to 3, then "and N more"). Log entries never block a delete. A cooked food that points at this one as its raw form keeps working (the link is already set to null on delete).
- A food that does not belong to the owner, or no longer exists: the normal not-found page.

### What the AI is told

- `SavedRef` gains `servingG` and `servingName`. `listSavedRefs` selects them.
- `formatSaved` adds the serving when there is one: `- id <id>: Weet-Bix (na), serving 45 g (2 biscuits)` or `..., serving 40 g` with no name.
- One rule added to the typed and photo prompts: when the eater gives servings or items of a saved food that has a serving, work the grams out from that serving (half a serving is half the grams; with a serving of "2 biscuits, 45 g", one biscuit is 22.5 g). An amount in grams always wins.
- No new AI calls. The recipe parse gets the same list and rule, which is harmless and helps "1 tub yoghurt" in a recipe.

## Constraints

- Next.js 16.5 server actions; React 19.3; Drizzle on Postgres (Neon in production, PGlite in tests); Vitest and Playwright with `LIFEOS_FAKE_AI=1`. Same stack and patterns as the photo logging work.
- Production migrations run in the Vercel build (`apps/web/scripts/migrate-on-deploy.ts`, wired into the `build` script). The new columns are nullable, so code and data stay compatible during the deploy. The latest migration on main is 0006; another session may add one first, so take the next free number when building.
- Copy: South African English, no dashes as punctuation, numbers with a comma for thousands ("3,974 kJ").
- The fake AI (`meal-ai-fake.ts`) returns a serving name for its "label" reading so e2e can check the whole path.

## Testing (what must be pinned)

- Saving from a scan stores the figures, serving grams and serving name; a second scan of the same name updates it; a USDA name clash saves "(pack)".
- A meal photo or empty photo on the scan path says it couldn't see a label and saves nothing.
- `formatSaved` with and without a serving; the prompt carries the new rule.
- Editing figures checks them with the owner's unit and flips the source to label; editing only the name keeps the source; the name clash message.
- Delete blocked by a meal (with the meal named), allowed when only log entries used it; editing a food changes a meal that uses it, and does not change a past log entry.
- A kJ owner sees kJ on the list, the food page and save mode.
- e2e: Meals, My foods, Scan a label, Save, the food appears marked label with its serving; open it, change the serving, delete it.

## Calls made in writing this up (the owner can overrule)

- A rescan, or a Today log, whose reading has no serving keeps the serving already saved. Only a reading with a serving replaces it.
- A label scan of a name that is saved as an AI estimate replaces the estimate's figures with the label's, as the existing upsert already does. A label beats a guess.
- The list is not paged. A personal food list runs to hundreds of rows at most, and the search box covers finding one.

## Left to the builder

- Badges for `product` and `estimate` sources. (Plan: `product` also shows "label", since its figures came from a pack's label; `estimate` shows "estimate".)
- Component and file layout, and whether the scan action shares code with `workOutPhotoAction`.
- How "Just saved" is carried to the list after a save (search param or state).
- Exact wording of the new prompt rule, within the meaning above.
