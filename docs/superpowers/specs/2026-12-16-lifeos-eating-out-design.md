# LifeOS: eating out (plan 6) design

Date: 2026-12-16
Status: approved by the owner, 2026-12-16
Parent design: `2026-12-14-lifeos-design.md` (sections 2, 4 and 7.7, "cheat-meal helper"). Where the two differ, this document wins for plan 6.

## 1. Intent and why

The owner eats at restaurants and wants to be told what to order so the day and the week stay on track. They also want to type dishes they are considering and see what each would cost them. Restaurant figures are hard to find in South Africa, and LifeOS has no way to log a restaurant meal short of guessing the calories.

Success: at the table, the owner types the restaurant, sees three real dishes with calories in about 15 seconds (at once on a repeat visit), and logs one with a tap.

## 2. Goals, non-goals and anti-goals

**Goals**

- Three dishes to order, taken from the restaurant's real menu and ranked against what the owner has left today.
- A box to check up to five dishes the owner is considering, side by side, each with a lighter way to order it.
- Each dish shows its effect on today and on the week before it is logged.
- A restaurant's menu is saved, so repeat visits are instant and give the same answer.
- A figure the owner corrects stays corrected.
- Eating out in place of a planned meal does not count both.

**Non-goals**

- Ordering, booking, prices, ratings, or finding restaurants nearby.
- Reading a photo of a menu. A sensible later addition.
- Allergy or diet profiles. "Not for me" on a dish covers dislikes.
- Working offline. The screen says it needs a connection.

**Anti-goals**

- Recommending a dish because its figure is wrong. The lowest number on a menu is often a mistake.
- Presenting an estimate as exact.
- Inventing dishes for a restaurant whose menu was not found.
- Suggesting the owner skip a meal or eat less than the day's target.

## 3. Constraints

- **AI.** Vercel AI Gateway, model `google/gemini-2.5-flash-lite`, on the free tier, which limits requests a minute (five when measured on 2026-12-16) and shares that limit with the meal AI. From 2026-12-17 the menu estimate alone uses `openai/gpt-5-mini` with low reasoning, also on the free tier and with its own limit, because a live comparison on Steers found it much closer to published figures. A menu lookup uses three requests, or four with a retry. A check uses one. The AI SDK's own retries are turned off here, because they wait on the limit and make the app seem to hang.
- **Search.** The Gateway's Perplexity search tool, at $5 per 1,000 searches, out of the monthly free credit. A live test on 2026-12-16 showed it works on the free tier, and it reads text from menu PDFs. The app itself fetches no restaurant sites.
- **Privacy.** The AI and the search get only the restaurant text, the dish text and the saved menu. They never get weight, remaining calories, workouts or the food log, because the app does the ranking itself.
- **Search results are untrusted.** Their text is data. The AI's answer must fit a fixed schema, names are shown as plain text, and a source link is shown only for an http or https address.
- South African English, kcal or kJ as set in Settings, and controls of at least 44 px on a 360 px wide phone.

## 4. Approaches

| | Approach | Trade-off |
|---|---|---|
| A | Fresh lookup each time; the AI chooses the three | Simplest, but slow on every visit, and picks change between visits |
| **B (chosen)** | Save each restaurant's menu; the app ranks it by a fixed rule | Repeat visits are instant and consistent, and corrections stick. Needs saved menus and a refresh button |
| C | Ask the AI with no search | Invents menu items |

The owner chose B on 2026-12-16.

## 5. The screen

A new page, `/eat-out`, opened by an "Eating out" button under Add food and Add workout on Today. It sits under the Today tab.

```
< Today
Eating out
[ Restaurant, and area if it helps ]  [Find]
Recent:  Steers   Hussar Grill   Kauai

Steers                        menu saved 16 Dec · Refresh
Meal  [ Lunch  v ]   [x] Replaces chicken wrap
About 700 kcal for lunch, leaving room for dinner

Order one of these
  Flame-grilled chicken, side salad
  520 kcal · 48 g protein · estimate
  820 left today after this
  [Log it]   [More]
  ...two more

Check what you're considering
[ king burger and chips, ribs                ]  [Check]
  King burger and chips
  1,600 kcal · 45 g protein · estimate
  260 over today, which sets the week back by 260
  [Log it]   [More]
  Lighter: skip the chips, about 1,150 kcal   [Log this instead]
```

- **Recent** lists the last six restaurants used. Tapping one opens its saved menu with no AI call.
- **More** holds: change the figure (calories, with protein, carbs and fat optional), "Not for me" (picks only: hides the dish and brings in the next best), and the source with its link.
- **Log it** logs the dish for the current log day and returns to Today. The entry can then be edited, moved to another day or deleted like any other.
- **Log this instead** logs the lighter version at its own figure, named for example "King burger and chips, skip the chips".
- The whole saved menu can be opened under "See the rest of the menu", with hidden dishes at the end and a way to bring them back.
- Check needs a restaurant name, because the log entry carries it. It does not need a menu to have been found.

## 6. How it works

### 6.1 What is left

- **Meal** is Breakfast, Lunch, Dinner or Snacks. It starts on breakfast before 10:30, lunch before 16:00 and dinner after.
- When the owner has planned meals in that slot that are not yet confirmed or skipped, a ticked "Replaces ..." names them all. Unticking it counts the restaurant meal on top of them.
- **Left today** = daily target - food logged today - planned meals still to be confirmed today, leaving out any being replaced. This holds back room for later planned meals, so it can be lower than "Remaining" on Today.
- **For this meal** = left today, less a share for each later main meal today that has no planned meal, or only a skipped one: 30% of the daily target for lunch and 35% for dinner. Without this, a lunch with no dinner planned would be offered the whole day.
- Only the ranking and the "About 700 kcal for lunch" line use the figure for this meal. The line on each dish uses left today.

**Replacing a planned meal.** Logging does it in the same step as the log entry. If only the owner eats the planned meal, it is marked skipped. If others eat it too, only the owner is taken off it, so the family's food stays on the shopping list. If any of those meals was confirmed, skipped or removed in the meantime, nothing is logged and the screen says the plan changed.

### 6.2 Looking up a menu

1. Match the typed text, ignoring case and extra spaces, to a saved restaurant. A match opens it.
2. Otherwise **search** once.
3. **Read:** one AI request lists up to 15 dishes from the results: name, what comes with it, type (main, light meal, side, dessert or drink), the figures the results give for that dish or none, and which result it came from. It also returns the restaurant's name as the results show it. Mains and light meals come first. Where a dish comes in sizes, it takes the smallest.
4. **Estimate:** a separate AI request gets only the dish names and what comes with them, and estimates a normal restaurant portion. It never sees the menu's figures. In a live test, one request doing both copied the menu's figures into its estimates, which would make the checks in 6.3 useless.
5. If an AI answer is malformed, try that request once more. A single bad dish is dropped rather than failing the whole menu.
6. If the name found has a word that was not typed, ask "Did you mean X?" before saving anything. In a live test, a made-up restaurant came back with another restaurant's menu. Ask the same when a word typed beyond the found name, such as an area, appears nowhere in the search results as a whole word: "Zanzibar Grill Pofadder" found a real "Zanzibar Grill" elsewhere. Refresh checks the text it searched for in the same way.
7. If no menu is found, say "Couldn't find a menu for X. Check the name or add the area." Checking typed dishes still works, from estimates alone.

**A restaurant without a menu.** Logging or correcting a typed dish there saves the restaurant with that dish and no menu date. The next visit shows the saved dishes with "No menu found yet" and a "Look again" button, and does not search by itself.

**Refresh** repeats steps 2 to 6 and replaces the menu. It keeps every dish the owner has corrected, hidden, or added by logging. A failed refresh keeps the old menu.

### 6.3 Which figure to trust

A menu figure is used only if it passes these checks. Otherwise the AI's estimate is used.

- It is from 20 to 4,000 kcal.
- Where protein, carbs and fat are all given, their energy (4, 4 and 9 kcal a gram) is within 35% of the stated energy.
- It is at least 70% of the AI's separate estimate for the same dish. Steers' "Burger & Chips" is listed at 299 kcal, which can only be the burger.
- Fewer than half of the figures on that menu failed the checks above. Otherwise none of that menu's figures are used. Nando's "Nandinos Chicken Burger & Chips" came back at 222 kcal because the whole list is per 100 g.

When a menu figure is turned down, More says so: "The menu lists 299 kcal, which looks wrong for this dish." A menu figure with no macros takes the estimate's macros, scaled to the menu's energy.

An owner's corrected figure always wins.

Every logged restaurant dish carries the "estimate" badge, with a note: "Steers. Figure from menucalories.co.za." or "Steers. Estimated." or "Steers. Your figure."

### 6.4 Choosing the three

- Only mains and light meals that are not hidden.
- First, dishes that fit what is left for this meal, by most protein per kcal. Ties go to the lower energy.
- If fewer than three fit, fill up with the lightest of the rest, each with its line from 6.5. If none fit, the heading becomes "Nothing here fits this meal. These are the lightest."

### 6.5 Effect on today and the week

- A dish that fits the day shows "820 left today after this". The week is unchanged, because the plan already expects the owner to eat to the daily target.
- A dish that goes over shows "260 over today, which sets the week back by 260". If the owner was already over, only what the dish adds is counted.
- The app's shared forecast is not changed. Comparing with the full weekly target instead was considered and dropped: with a 1 kg goal the safe daily minimum often makes that target unreachable, so even a salad would read as thousands short.

### 6.6 Checking typed dishes

- Up to five dishes, separated by commas or new lines, 300 characters in all.
- One AI call gets the text and the saved menu. For each dish it returns the saved dish it matches, or an estimate, plus one lighter way to order it with the energy that saves, or none.
- A match uses the saved figure, so a dish shows the same number in both halves of the screen.
- A checked dish that is logged or corrected joins the saved menu. One that is only checked does not, and neither does a lighter version.

### 6.7 When things fail

- **Busy:** when the Gateway answers 429, say "The free AI is at its limit. Try again in a minute." The app does not count requests itself.
- **Down or too slow:** stop after 45 seconds in all and say "Couldn't look that up right now. Try again in a moment." What was typed stays.
- **No profile yet:** show the same profile prompt as Today.

### 6.8 Data

Additive migration only.

- `restaurant`: owner, name as shown, normalised name (unique per owner), when the menu was last read (empty when none was found), when last used.
- `restaurant_dish`: restaurant, name, what comes with it, type, energy and macros in use, basis (`menu`, `estimate` or `owner`), the menu's listed energy if it was turned down, source address, hidden flag, and whether the owner added it.
- `food_log` already has the source value `cheat`, the estimate flag and the note. Nothing changes there.

## 7. Testing

- Unit tests for the trust checks, the ranking, what is left, and the effect on the day, using the real Steers and Nando's cases above.
- Server tests with a fake AI and fake search: first visit, repeat visit with no AI call, malformed answer then success, no menu found, a different restaurant found, refresh keeping corrections, the limit reached, replacing a meal eaten alone and one that is shared, another owner's data refused.
- Browser tests at 360 px with the fakes. Tests never call the live Gateway.
- Before the build is called done, one paced live run for Steers, Nando's, The Hussar Grill, Ocean Basket and a made-up restaurant.

## 8. Builder's calls (the owner can override)

- Its own page rather than a third panel on Today.
- Ranking by protein per kcal among dishes that fit.
- The 70%, 35%, half-the-menu and 20 to 4,000 kcal limits.
- The times that set the meal, and the shares held back for unplanned later meals (30% lunch, 35% dinner).
- A shared planned meal stays on for the family when the owner eats out.
- "Not for me" on picks.
- Everything from a restaurant is marked as an estimate, even with a menu figure.

## 9. Left to the builder

Component structure, exact schema and prompt wording, how the fake AI behaves, and styling within the existing look.
