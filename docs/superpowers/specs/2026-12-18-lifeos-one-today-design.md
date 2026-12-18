# LifeOS: one consistent model of "today"

Status: draft for the owner's approval, 2026-12-18.
Parent design: `2026-12-14-lifeos-design.md`. Follows the UX audit of 2026-12-18 and the "Deficit to go today" change of 2026-12-17 (commit 7242afb).

## 1. Why

The forecast is the reason LifeOS exists: the owner wants to see, at any moment, whether the day and the week are on track for their fat-loss goal. The UX audit found that the screens tell different stories and that one of them moves the wrong way:

- Logging a 500 kcal breakfast made the week's projection better by 1,360 kcal, because a day with nothing on it counts at the target and a day with anything on it counts as only that food.
- A past day with only breakfast logged (569 kcal) shows a 1,660 kcal deficit, as if nothing else was eaten.
- Four different "how much can I eat today" figures appear: Today's big figure (full goal), Week's day header and Eating out (capped at the minimum intake), and the week card's "eat about X a day" (catch-up for the week).
- Deficits are shown as negative numbers ("target −3,850", "−240 a day"), and "−240 a day" can appear while the week is ahead.
- At breakfast time Today says "Past today's deficit target" in green, which reads as "done" but means "1,680 kcal of room".

Success: one figure for the day's room on every screen; logging food never improves a projection; every line reads correctly at 07:00 and at 21:00; days on assumptions are named and fixable.

## 2. Decided by the owner

- **The full goal leads everywhere** (2026-12-18). Today, the Week day header and Eating out all work from the full goal deficit, not the figure capped at the minimum intake. The minimum becomes a guard line. This keeps the owner's 2026-12-17 choice that Today shows the full goal.
- **Today's headline is the projected deficit for the day, with room left to eat beneath it, and a workout banks extra deficit** (option A, 2026-12-18). A workout raises the deficit ("1,050 deficit, 500 ahead"); it does not raise the room left to eat. The other options were: B, a workout also raises the room (eat it back); C, room left to eat as the headline with the deficit beneath (the remaining-intake framing the owner moved away from on 2026-12-17).
- The owner handed over the rest with "proceed"; the calls below marked *(Claude's call)* were proposed to the owner in the conversation and not disputed.

## 3. The model

Terms, per day, in kcal:

| Term | Meaning |
|---|---|
| B | Baseline burn (sedentary, from the profile), as today |
| E | Net exercise logged for the day, as today |
| T | The day's share of the weekly target deficit: (goal + carry-in) ÷ 7, as today |
| I | **Goal intake** = B − T. Not capped at the minimum. May be below M. |
| M | Minimum daily intake from Settings (the floor), as today |
| L | Food logged for the day |
| P | Planned meals for the day that are neither skipped nor confirmed (confirmed ones are already in L) |
| C | Committed food = L + P |

### 3.1 Today (the log day in progress)

- **Projected deficit** D = B + E − max(C, I). With nothing over the goal intake, D = T + E: on target, plus any workout. Logging or planning food can only lower D, never raise it. *(Claude's call: an unfinished day counts at least the goal intake.)*
- **Room left to eat** R = I − C. Workouts do not change R (option A).
- **Guard line**, shown only when I < M (the goal needs eating below the minimum): "Your minimum is 1,855 kcal, 175 more than your goal allows. A 175 kcal workout covers it." The figure is M − I. When a logged workout already covers M − I, the line says "Today's workout covers the gap to your minimum." *(Claude's call on wording; builder may tune.)*
- Planned meals count in C whatever their slot time. The existing "Includes breakfast, planned and not yet confirmed" note stays, extended to any planned meal still counted.

### 3.2 Past days

- A past day counts at C when C ≥ M.
- A past day with C < M (including C = 0) counts at max(I, M) and is flagged. *(Claude's call: the owner would not eat below their minimum on purpose, so a total that low almost always means a forgotten meal. Empty days and short days follow the same rule, so logging a partial day never scores better than logging nothing.)*
- This replaces today's rule, where an empty past day counts at the capped target intake and a short past day counts as logged.

### 3.3 Days ahead

- Unchanged in substance: a future day counts at max(C, max(I, M)). With nothing planned that is the capped target intake, as today. The week projection stays realistic about the minimum: you cannot plan to eat below it.

### 3.4 The week

- **So far** and **pace** are unchanged, except that past days use the new past-day rule (3.2). Today keeps its time-based share of the burn for "so far".
- **Projected** uses 3.1 for today (with max(C, max(I, M)) in place of max(C, I), so the week projection respects the minimum) and 3.2 and 3.3 for the other days.
- **To finish**, the minimum, the shortfall and the carry offer are unchanged in logic.
- The day and the week then tell one story when the goal sits below the minimum: Today shows the full-goal target and the guard line; the week card shows the shortfall the minimum causes, which exercise can cover.

## 4. What each screen shows

All deficits are shown as positive figures with the word "deficit" or a label that says so. A surplus is shown as "over", never with a minus sign. *(Claude's call.)*

### 4.1 Today, the day in progress

```
550 kcal deficit today
Target 550 · on target
1,680 kcal left to eat and stay on target
Your minimum is 1,855 kcal, 175 more than your goal allows. A 175 kcal workout covers it.
Eaten 0 · Planned 0 · Burn 2,230 expected (970 so far)
```

Headline states (D against T, compared on the figure rounded to 10 in the owner's unit):

| State | Headline | Second line |
|---|---|---|
| D ≥ T + 10 | "1,050 kcal deficit today" | "Target 550 · 500 ahead" |
| within 10 | "550 kcal deficit today" | "Target 550 · on target" |
| 0 < D < T − 10 | "350 kcal deficit today" | "Target 550 · 200 short" |
| D ≤ 0 | "No deficit today" | "200 kcal over your burn · target 550" |

Room line: R > 0: "1,680 kcal left to eat and stay on target". R ≤ 0: "Nothing left to eat without going short". In the owner's unit (kcal or kJ) as everywhere.

The "about" prefix and the green "past target" caption go. Green marks ahead or on target; the warning colour marks short or over.

### 4.2 Today, a past day (`/today?day=`)

Headline: the day's counted deficit, "1,660 kcal deficit". If the day is flagged under 3.2: "Only 569 kcal logged, so it counts at your minimum (1,855)." with the day's Add food button just below, as now. No room line and no guard line on past days.

### 4.3 Week tab, day header

"0 of 1,680 kcal" uses I, not the capped figure. When I < M, a muted line beneath: "Your minimum is 1,855." Macros line unchanged.

### 4.4 Week card (Today, Week, Progress)

| Line | Now | New |
|---|---|---|
| Header | target −3,850 kcal | Target deficit 3,850 kcal |
| Day cells | −1,660, −370 | 1,660, 370; a surplus day shows "+200" in the warning colour with an accessible label "200 over" |
| So far | −3,740 (pace −2,440) | 3,740 deficit (pace 2,440) · 1,300 ahead |
| To finish | −40 a day for 2.5 days (eat about 2,180 kcal a day) | 40 deficit a day for 2.5 days (eat about 2,180 kcal a day); when no more deficit is needed: "Eat about 2,180 kcal a day and you'll still hit the target." (existing wording) |
| Projected | −3,880 of −3,850 | 3,880 of 3,850 deficit |
| Final (past weeks) | Final −3,700 of −3,850 | Final 3,700 of 3,850 deficit |

The status pill ("1,300 ahead of pace") is unchanged.

### 4.5 Notes under the week card (Today and Progress)

- Replaces "N days have no food logged and are counted at your target." with: "N days have less than your minimum logged and are counted at it." linking to the first such day's Today view (`/today?day=`). When max(I, M) = I, "at your target" instead of "at it". *(Claude's call.)*
- "N days have meals you haven't confirmed." now links to the first such day's Today view, where Confirm is a visible button, instead of the Week tab. *(Claude's call, from the audit.)*
- Progress, past weeks: "(N days counted at your minimum)" in place of "counted at target".

### 4.6 Eating out

"Left today after this" and the meal room use I in place of the capped target intake, so they match Today's room line. The later-meal shares (`LATER_SHARE`) are taken of I. No other change.

## 5. Not changing

- The forecast's weekly logic for the minimum, the shortfall and carrying a shortfall into next week.
- Settings' suggested macros, which stay on the capped intake.
- How workouts are estimated, and the activity list.
- The time-based "so far" for today, and the 04:00 log-day boundary.
- The other audit items (navigation, the Add food panel, polish). They are separate pieces of work.

## 6. Anti-goals

- Any screen showing a different "room left today" figure from Today.
- Logging food making any projection better.
- A minus sign meaning "good".
- Telling the owner to eat below their minimum without saying so.

## 7. Approaches considered

- **Fix each screen's wording only.** Cheap, but the projection would still improve when food is logged, and the figures would still disagree. Rejected.
- **One model in the forecast engine, screens read from it (chosen).** `computeWeekForecast` gains the goal intake, the per-day counted intake under the new rules, the room and the flags; Today, Week, Progress and Eating out read those instead of working figures out themselves.
- **Show both the full-goal and the capped figure on every screen.** Most transparent, but doubles every number. The owner chose the full goal with a guard line instead.

## 8. Left to the builder

- Names and shapes of the new forecast fields, and whether `todayDeficit` is replaced or extended.
- Exact colours (use the existing mint and warning tokens) and layout of the new Today lines within the current hero.
- Test cases, including: logging food never raises Projected; a past day under the minimum counts at max(I, M) and is flagged; the guard line appears only when I < M; kJ users see the same rounding behaviour; the 00:00 to 04:00 window still belongs to the previous log day.
- Updating e2e specs whose text changes (today, week, progress, eat-out).
