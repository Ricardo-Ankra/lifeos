# LifeOS navigation pass: design

Approved by the owner on 2026-12-18. Second item from the 2026-12-18 UX audit, after one-today.

## Intent

The audit found three places that are hard to reach or easy to misread:

- Settings opens only from an unlabelled sliders icon on Today. From Week, Shop, Meals or Progress there is no way to it.
- Eating out opens only from the button on Today. My foods hides behind a button in the Meals header.
- Today's lone "‹" looks like Back, but it goes to yesterday.

The aim is that everything the owner uses has one obvious home, and every arrow says where it goes.

## Goals

1. Settings is one tap away from every tab, in the same place, with the usual sign.
2. The Meals tab becomes the owner's food library: meals, foods and restaurants side by side.
3. Today's day arrows name the day they open.

## Non-goals

- No change to what any screen computes or shows below its header.
- No new routes for existing screens. `/meals`, `/meals/foods` and `/eat-out` keep their addresses, so saved links, the offline cache and the Today button still work.
- Detail screens (a meal, a food, the new-meal form) keep their own Back links.

## Anti-goals

- A sixth tab. Five already fill a 360 px phone; six makes every label smaller.
- A "More" menu. It hides things again, which is the problem being fixed.
- A gear that moves around between tabs, or sits in a different spot on one of them.

## Approaches

| Approach | Trade-off | Verdict |
|---|---|---|
| Gear on every tab, Meals as a three-part library, named day arrows | Each tab header gains one button; Eating out moves under Meals | Chosen |
| A sixth "Out" or "Settings" tab | Simple to find, but crowds the bar at 360 px | Ruled out |
| A "More" menu holding Settings, My foods and Eating out | One tidy entry point, but everything in it is hidden again | Ruled out |

## Decisions

### 1. Settings from every tab

- A gear icon replaces the sliders icon. It is a 44 px round button with the accessible name "Settings".
- It sits at the right end of the title row on all five tabs: Today, Week, Shop, Meals and Progress. On the three library screens (below) it sits in the shared library header.
- The link carries the tab it came from: `/settings?from=week`. Settings' Back link then reads "Back to Week" and goes there. A missing or unknown `from` falls back to Today, as now. (My call: this works without JavaScript and offline, unlike going back in browser history.)

### 2. Meals becomes the library

- `/meals`, `/meals/foods` and `/eat-out` share one header: the title "Meals", the gear, and a three-part switch beneath: **Meals | My foods | Restaurants**. The part you are on is marked as current, for sight and for screen readers.
- Each part is a link to its existing address. The bottom tab bar shows Meals as current on all three.
- "My foods" leaves the Meals header. "New meal" stays on the Meals part; the label scanner stays on My foods.
- Restaurants is the existing Eating out screen: find a restaurant, your recent ones, and a restaurant's picks. Its "Back to Today" link goes, since the tab bar now carries you home.
- The "Eating out" button on Today stays as the quick way in and opens `/eat-out` as now.
- My foods loses its "Back to Meals" link, as the switch replaces it.

### 3. Today's arrows name the day

- The arrows move to a row of their own under the title, because a weekday title, two named arrows and the gear do not fit one row at 360 px.
- Back reads "‹ Thu" (the short weekday of the day before) on the left.
- On a past day, forward reads "Sat ›" on the right, or "Today ›" when the next day is today. Today itself has no forward arrow, as now.
- Accessible names keep their current start and add the day: "Previous day, Thursday", "Next day, Saturday", "Next day, today".
- The gear stays at the right of the title row, matching the other tabs.

## Left to the builder

- The gear's drawing, in the same 24 px stroke style as the other icons.
- Whether the shared library header is one component or two small ones, as long as all three screens render the same title, gear and switch.
- What the restaurant picks view shows above its content, as long as the shared header and switch stay on top.
- Updating end-to-end tests that click "My foods" in the Meals header, or rely on the Eating out page's own title or its Back link.
