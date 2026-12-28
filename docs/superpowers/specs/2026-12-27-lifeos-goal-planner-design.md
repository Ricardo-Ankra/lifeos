# LifeOS: goal planner

Date: 2026-12-27. Status: approved by the owner 2026-12-27. Size: project, built in three steps.

Second of three builds from the owner's feedback of 2026-12-27. Missed days is live. Fibre follows with its own design.

Lines marked **(my call)** were settled by the designer, not the owner.

## Why

Today the only goal is one number in Settings, "Weekly fat-loss goal (kg)". The owner wants to say what they are after and have the app do the sums, in their words: "if I say I weigh 80kg, I want to lose weight and have a target of 72kg, in 8 weeks, this is what my Macros and caloric intake should be", based on "the strongest scientifically backed research".

The owner weighs in once a week, does strength training, and has access to a gym InBody scale that reports body fat and muscle mass.

## Goals

- Choose fat loss, maintenance or muscle gain, with a target weight and a date.
- See the recommended pace and the owner's own date side by side, with calories, macros and the exercise each one needs, and choose.
- Record InBody body fat and muscle, and use lean mass to estimate the burn.
- Suggest a change when the scale and the log disagree. The owner accepts or leaves it.

## Non-goals

- Changing calories or dates without the owner accepting.
- A full body-weight simulation (Hall's model). Every weigh-in and InBody reading is kept, so one could be added later.
- Reading an InBody sheet from a photo, Strava, or fibre.
- Periodised plans such as diet breaks or refeeds.

## What would make this a failure

- A plan that looks fine on screen but hides that it needs hours of exercise a day.
- Closed weeks changing their result because a new goal was set.
- Suggestions triggered by ordinary water weight.

## Approaches

- A. Bigger Settings form: replace the one number with goal type, weight and date. Cheapest, but the goal has no start, so changing it re-judges every past week, and progress has nothing to measure from.
- B. **Chosen by the owner, with InBody readings.** A saved goal with a start date. Each week uses the goal in force at the time.
- C. A full simulation of weight, fat and lean mass. More realistic curves, but far more to build and it needs body-composition history the app does not have yet.

## What the research supports

| Decision | Figure used | Evidence |
|---|---|---|
| Fat loss pace | 0.7% of body weight a week | Garthe 2011, 24 athletes who strength trained: 0.7% a week kept or gained more lean mass than 1.4%. Small trial, and its 12-month follow-up found no lasting difference. [1] |
| Size of the deficit | warning over about 500 kcal a day | Murphy and Koehler 2022, meta-analysis: larger deficits impaired lean mass gains from strength training. The exact cut-off is disputed. [2] |
| Protein, fat loss | 2.0 g per kg | Above the 1.6 g plateau found by Morton 2018 [3]. Mettler 2010 found less lean loss at 2.4 than at 1.0 g while dieting [4]. Helms 2014 suggests 2.3 to 3.1 g per kg of lean mass for lean lifters [5]; 160 g at 80 kg falls inside that at 16% body fat. |
| Protein, maintenance | 1.6 g per kg | Morton 2018. [3] |
| Protein, muscle gain | 1.8 g per kg | Middle of the 1.6 to 2.2 g in Iraki 2019. [6] |
| Fat | 0.8 g per kg | Inside the 0.5 to 1.5 g in Iraki 2019. [6] |
| Muscle gain pace | 0.25% of body weight a week | Low end of the 0.25 to 0.5% in Iraki 2019 [6]. Helms 2023, a small trial, found faster gain mostly added fat [7]. At 80 kg this is 220 kcal a day, about 10% over the burn, which matches the 10 to 20% surplus in Iraki. |
| Burn from lean mass | 370 + 21.6 x lean kg | Cunningham 1991. A 2023 review of 29 athlete studies lists it among five equations not significantly different from measured values. [8] |
| Burn without a reading | Mifflin-St Jeor, as now | Within 10% of measured for about 82% of 337 adults. [9] |

The evidence is strongest for protein. The pace figures come from small trials and expert reviews, so they are good defaults and not settled facts. The Goal screen has a "Where these figures come from" section with this table in short form.

**7,700 kcal per kg stays for every goal (my call).** The first weeks lose faster than this predicts, because of water, and long diets lose more slowly, because the burn falls [10]. The app handles the second part by recalculating the burn from each new weigh-in, and the check-ins catch the rest. A figure that varies with body fat was considered. For a lean person it assumes more of the loss is muscle and so sets a smaller deficit, but keeping muscle is what the protein, the pace and the strength training are for.

## The goal

A saved goal holds:

| Field | Meaning |
|---|---|
| Kind | fat loss, maintenance or muscle gain |
| Start day | the log day it was saved |
| Origin day and weight | where this effort began; progress is measured from here |
| Target weight | for maintenance, the weight to hold |
| Target date | none for maintenance |
| Pace | percent of body weight a week (recommended) or a fixed kg a week (own date); zero for maintenance |
| Burn adjustment | kcal a day added to or taken off the estimated burn; starts at 0, changed only by an accepted suggestion |
| Suggestions hidden until | set by "Leave it" |

Saving a change adds a new version. Older versions stay.

- **Goal in force.** A week uses the latest version that started on or before that week's Sunday. A change therefore applies to the whole current week and never to a closed one. Weeks before the first version use the first version.
- Saving twice on one day replaces that day's version.
- A change that keeps the same kind keeps the origin and the burn adjustment. A different kind sets a new origin and keeps the burn adjustment, since that is about the person and not the goal **(my call)**. Changing kind and back on the same day keeps the first origin **(my call, step 2)**.
- There is no "end goal" button. Someone with nothing to lose or gain chooses maintenance.

**Existing goal.** The migration turns the current weekly figure into a fat-loss goal at that fixed pace, starting 2000-01-01, with no target weight or date and no origin. Nothing changes on the day of release. Progress says "Losing 1 kg a week. Set a target." The old column stays in the database, unread.

**New owner.** With no goal, Today, Week and Progress show the existing "finish your profile" panel until the profile is complete, then the same panel asking for a goal with a button to the Goal screen.

## What each week works out

For the week's goal version, using the latest weight up to that week's Sunday, as now:

1. **Resting burn.** With at least one body fat reading in the 56 days up to that Sunday: 370 + 21.6 x weight x (1 - average body fat of those readings). Otherwise Mifflin-St Jeor.
2. **Baseline burn.** Resting burn x 1.2, plus the burn adjustment.
3. **Minimum.** As now: the highest of resting burn, 1,500 (male) or 1,200 (female), and the owner's own minimum. The burn adjustment does not move it.
4. **Weekly target.** Pace in kg x 7,700. Positive for fat loss, zero for maintenance, negative for gain.
5. **Goal intake.** Baseline burn less a seventh of the weekly target.
6. **Macros.** Protein and fat per kg from the table for that kind, carbs from what is left of the goal intake or the minimum, whichever is higher. Macros typed in Settings still win, and the Goal screen says so when they are in use.

InBody tends to read about 3 points low on body fat against a DXA scan, with wide limits for any one person [11]. At 80 kg that overstates the burn by about 65 kcal a day. The app applies no correction **(my call)**: the error differs per person, and the check-ins measure the actual gap.

What a body fat reading does at 80 kg, 1.80 m, 35, male:

| Reading | Resting burn | Baseline burn |
|---|---|---|
| none | 1,755 | 2,106 |
| 16% | 1,822 | 2,186 |
| 20% | 1,752 | 2,103 |
| 24% | 1,683 | 2,020 |

## Maintenance and muscle gain in the day and week

Fat loss keeps today's rules exactly. A workout there adds to the deficit and leaves the room to eat alone.

For maintenance and gain:

- A workout raises the room to eat by its net burn, because the aim is a set balance. The extra calories go to that day's carbs target, on top of carbs typed in Settings as well **(my call)**.
- Today or a day ahead counts at no less than that day's goal intake, workouts included, or the minimum if higher.
- Past days follow the missed-days rules: no full log means the day counts at the burn. For a gain goal that is a day with no surplus. A light day rated As logged counts at what was logged or the minimum, whichever is higher.
- There is no carry and no "short this week". A carry already stored for such a week is ignored.
- Each day keeps its own normal target. The rest of the week does not make up for a day that went over or under **(my call)**: catching up on a missed surplus mostly adds fat, and maintenance should not follow a big day with a strict one. The week card therefore has no "To finish" line for these goals. "So far" gives the average a day against the burn ("60 a day over your burn") and "Projected" gives the same average for the whole week.
- The average so far covers days gone and today. Today counts as a whole day at no less than its goal intake, so a morning with nothing logged does not read as far under.
- A week is **on target** when that average is within 100 kcal a day of the target **(my call)**. Outside that it says how far over or under. Eating too much on a gain goal is flagged as well, since the extra is mostly fat.

Wording by kind:

| Place | Fat loss (unchanged) | Maintenance | Muscle gain |
|---|---|---|---|
| Today, headline | 620 kcal deficit today | At your burn today, or 120 kcal over your burn today | 220 kcal surplus today |
| Today, detail | Target 620, on target | Target: match your burn, on target | Target 220, on target |
| Today, room | 400 kcal left to eat and stay on target | 400 kcal left to reach your burn | 400 kcal left to reach your target |
| Today, room used up | Nothing left to eat without going short | You have reached your burn | You have reached your target |
| Week line | Target deficit 4,310 kcal | Target: match your burn | Target surplus 1,540 kcal |
| Status pill | 300 behind pace | On target, or 900 over this week | On target, or 900 under target |
| Day strip | 620, or +200 for over | -40 or +120 against the burn | +220, or -100 for under |
| Finished week | Final 3,900 of 4,310 deficit | Final 60 a day over your burn | Final 1,400 of 1,540 surplus |

The day strip shows signs only for maintenance and gain, where both directions matter. The eating-out page and the meal suggester use the room figure and need no new wording beyond the same "room" line.

**Carry, fat loss only.** A carry into next week is limited to a quarter of next week's target, and never so much that the goal intake falls below zero. The rest is dropped with the existing note. This closes the gap left by missed days, where carrying a wholly missed week could ask for a negative intake. Carries already stored are not changed.

## The Goal screen

Opens from a goal card on Progress, above Weight, and from Settings, where a one-line summary and a link replace the old field. Back returns to where it was opened.

```
< Goal

I want to
[ Lose fat ] [ Maintain ] [ Build muscle ]

Weight now    80.0 kg (weighed 26 Dec)
Target weight [ 72   ] kg
My date       [ 21 Feb 2027 ]  8 weeks

+-- Recommended ---------------+  +-- Your date -----------------+
| 0.7% a week, 0.56 kg at first|  | 1 kg a week                  |
| There by 11 Apr 2027         |  | There by 21 Feb 2027         |
|                              |  |                              |
| Deficit   616 kcal a day     |  | Deficit   1,100 kcal a day   |
|   from food        351       |  |   from food        351       |
|   from exercise    265       |  |   from exercise    749       |
| Exercise  1,860 kcal a week  |  | Exercise  5,240 kcal a week  |
|                              |  |                              |
| Eat       1,755 kcal a day   |  | Eat       1,755 kcal a day   |
| Protein 160  Fat 64  Carbs 135 | | Protein 160  Fat 64  Carbs 135 |
|                              |  | ! Faster than 1% a week and  |
|                              |  |   over 500 kcal a day. More  |
|                              |  |   of the loss may be muscle. |
| [ Use recommended ]          |  | [ Use my date ]              |
+------------------------------+  +------------------------------+

Both eat the same because food is already at your minimum
of 1,755. The faster date is all extra exercise.

Where these figures come from  v
```

Example: man, 35, 1.80 m, 80 kg, no InBody reading, saved 27 December 2026. On a phone the two cards stack, recommended first.

- The food part of a deficit goes down to the minimum and no further. The rest is shown as exercise, by day and by week, never hidden. The sentence under the cards appears whenever both plans sit at the minimum.
- Deficit and exercise for the recommended pace are the figures at the start. The screen says they fall as weight falls.
- Changing any field redraws both cards without saving.
- With the date left empty only the recommended card shows.
- Maintenance shows one card: the weight to hold (now, editable), the burn, and macros.
- A weight to hold must be within 3 kg of the weight now, or the app would feed the burn for good and never get there **(my call, step 2)**.
- Muscle gain shows the same two cards, with "Surplus" in place of the deficit lines and no exercise requirement. A line reminds the owner that the surplus only helps alongside strength training.
- If the last weigh-in is over 14 days old, the screen asks for a new one first but does not block.

Limits, each explained next to the field:

| Rule | What happens |
|---|---|
| Fat loss target not below the current weight, or gain target not above it | refused, at least 0.5 kg difference |
| Fat loss target under a BMI of 18.5 | refused, with the lowest weight allowed |
| Own date faster than 1 kg a week (fat loss) | refused, with the earliest date offered as a button |
| Own date slower than 0.25 kg a week (fat loss) | refused, with the latest date offered |
| Own date faster than 0.5% of body weight a week (gain) | refused, with the earliest date offered |
| Own date slower than 0.1 kg a week (gain) | refused, with the latest date offered |
| Fat loss over 1% of body weight a week, or over 500 kcal a day | allowed, with the warning shown on the card |

The 500 kcal warning also applies to the recommended card when its deficit is above that, in softer words: "A little over 500 kcal a day. Strength training and protein matter more here." **(my call)** The recommended pace is itself capped at 1 kg a week.

## Progress card

```
Fat loss                          Change
80.0 --------------o--------- 72.0
          76.4 kg, 45% there
On course for 14 Apr. Target 11 Apr 2027.
Body fat 18.1%  Lean 62.6 kg  Muscle 35.4 kg
```

- "On course for" uses the current weight and the goal's pace, not the scale trend.
- The body line shows only once there is a reading, with the change since the origin when there are two or more.
- With no target (the migrated goal) it reads "Losing 1 kg a week. Set a target."
- Maintenance reads "Holding 72 kg. Now 72.3."

## InBody readings

The weigh-in form on Progress gains two optional boxes:

```
Weight (kg) [ 78.6 ]     Day [ 2 Jan ]
From an InBody scan (optional)
Body fat (%) [ 18.9 ]    Skeletal muscle (kg) [ 35.6 ]
Scan at the same time of day, before training and eating.
```

- Body fat 3 to 60%. Muscle 10 to 70 kg and less than the lean mass the other two figures give. Decimal comma works as in the other figure fields.
- Saving a day again with the boxes empty keeps the readings already there. Deleting the weigh-in removes them.
- The weigh-in list shows them: "Sat 2 Jan: 78.6 kg, 18.9% fat, 35.6 kg muscle".
- Lean mass is weight x (1 - body fat). Skeletal muscle is shown and kept but feeds no sums, because the burn formula is built on lean mass.
- A reading moves the current week's burn at once, as a weigh-in does. Closed weeks change only if a reading is added with a date in that week or up to 56 days before it.

## Check-ins

One suggestion at a time, on Progress and the Goal screen, worked out when the page loads. Nothing changes until the owner accepts.

```
Your burn looks lower than estimated
Over 6 weeks you logged a 600 kcal daily deficit, but the scale
shows about 350. Lower your estimated burn by 250 kcal a day?
[ Accept ]  [ Leave it ]
```

**What it compares.** The weigh-ins since the later of the goal's origin plus 7 days (the first week is mostly water) and 56 days ago. A straight line through them gives the actual change per week. The logged balance is the average daily deficit or surplus the app counted from the first of those weigh-ins to the last, recalculated with the burn adjustment now in force so an accepted change is not suggested twice.

The two are compared weigh-in by weigh-in: the loss logged so far is added back to each weight, and the slope of a line through the results is the gap. A log that explains the scale gives a level line however unevenly the days went, so a holiday or a run of big days does not look like a wrong burn **(my call, step 3 review)**.

Days counted on the automatic rule are a guess: they earn no deficit, but nobody knows what was eaten. So the balance is worked out twice, once with those days as counted and once leaving them out. The app speaks only when both versions pass the rules below and point the same way, and it uses the smaller gap **(my call)**. Without this, ten missed days in six weeks could look like a wrong burn estimate. Days the owner rated count as rated in both. The card quotes the version it used.

**When it may speak.** All of these:
- at least 5 weigh-ins covering at least 28 days, the last within 10 days;
- no more than 1 day in 4 without a full log (counted on the automatic rule, or rated Normal, Big or Blowout);
- the gap is more than 1.5 times its likely error, taking weigh-in noise as the scatter around the line or 0.6 kg, whichever is larger.

With weekly weigh-ins the first possible suggestion comes about five weeks after the goal starts. That early it can only see a gap of roughly 310 kcal a day. By eight weigh-ins it can see about 150.

**What it can suggest,** in this order:

| Finding | Suggestion | On accept |
|---|---|---|
| The last two weigh-ins are at or past the target | Move to maintenance at the target weight | new maintenance goal |
| The target date has passed | Open the Goal screen to set a new date | nothing saved |
| Scale and log disagree | Change the estimated burn by the gap, rounded to 10, at most 300 at a time and 500 in all | new version with the adjustment |
| Scale and log agree, but the weight will arrive over 14 days after the target date | Move the date to where the trend points | new version, fixed pace to the new date |
| Fat loss of 2 kg or more, over 40% of it lean, and a pace above 0.5% a week | Slow to 0.5% a week | new version at 0.5%, new date |
| On maintenance, the last two weigh-ins are both more than 3 kg to the same side of the weight to hold | Open the Goal screen to set a new goal **(my call, step 3)** | nothing saved |

- The first two rows and the last need no trend and skip the "when it may speak" rules.
- The lean row needs at least 4 body fat readings over at least 28 days, comparing the average of the first two with the last two. InBody follows the direction of fat loss over a diet reasonably well [12], but single readings swing with water, which is why it waits for four.
- If the trend is slower than the slowest pace allowed, the date row opens the Goal screen instead of naming a date.
- When too few days have a full log and the scale is off plan, the card says so with no button: "The scale is behind the plan, but 12 of 42 days have no full log, so the app can't tell why."
- "Leave it" hides suggestions for 14 days.
- Accepting a new burn, date or pace also waits 14 days before the next suggestion, so one change can settle. Changing the kind of goal ends the wait **(my call, step 3)**.
- The date row also needs the log to say the date will be missed. A slow trend that the log does not explain can be water **(my call, step 3)**.
- The date row starts from the line and not from the last weigh-in, and the weight has to be short of the target on the 14th day after the date by more than 1.5 times the line's likely error. One watery weigh-in is not a missed date **(my call, step 3 review)**.
- The date row and the "off plan" card use only the weeks since the goal was last changed, and wait for 5 weigh-ins over 28 days of them. A new date or pace is not judged by the weeks before it **(my call, step 3 review)**.
- The balance covers the day of the first weigh-in up to the day before the last **(my call, step 3)**.
- The lean row looks at every reading since a week after the goal's origin, not only the last 56 days, because monthly scans would never give four **(my call, step 3)**.
- At the 500 kcal limit with the gap still there, the card says so with no button, and says what to check: food left out when the burn was lowered, portions logged too large when it was raised **(my call, step 3)**.
- 0.6 kg, 1.5, 40% and the caps are starting guesses, kept in one place **(my call)**.

## Other cases

- Gaining on a fat-loss goal: progress shows 0%, never a negative.
- A goal saved while offline is refused with the message used elsewhere for actions that need a connection.
- Weights and calories follow the owner's unit setting (kcal or kJ), rounded to 10 as elsewhere.
- Every goal and reading belongs to one owner. Another account can neither read nor change them.

## Build order

Each step is planned, tested and released on its own.

1. **Fat loss.** Goal versions and migration, Goal screen, Progress card, InBody entry and the lean-mass burn, carry limit, Settings summary. "Maintain" and "Build muscle" are not shown yet.
2. **Maintenance and muscle gain.** The balance rules and wording above, on Today, Week, Progress and eating out.
3. **Check-ins.** In step 1 and 2 the target-reached and date-passed states show as plain text on the card.

## Left to the builder

- Table and column names, file layout, and whether the version lookup happens in the query or in code. The next migration number is 0010.
- Exact wording beyond the tables, and styling within the existing panels and 44 px tap targets.
- How the two cards recalculate while typing, as long as the server repeats every check on save.

## Testing

- Unit: every figure in the worked example; each limit at its edge; goal in force across a mid-week change, a closed week and weeks before the first goal; burn with and without readings and at the 56-day edge; macros per kind; carry limit; each wording cell in kcal and kJ; every suggestion row, each "when it may speak" rule on both sides, and no repeat after accepting.
- Server: migration of an existing profile gives the same week figures as before; saving twice in a day; blank InBody boxes keep readings; another owner's goal is refused.
- E2e: set the 80 to 72 kg goal and see the plan on Today and Progress; change it and see last week's result unchanged; add a reading and see the burn move; accept and leave a suggestion.

## Sources

1. Garthe 2011: https://www.pubmed.gov/21896944/
2. Murphy and Koehler 2022: https://www.pubmed.gov/34623696/
3. Morton 2018: https://pubmed.ncbi.nlm.nih.gov/28698222/
4. Mettler 2010: https://pubmed.ncbi.nlm.nih.gov/19927027/
5. Helms 2014: https://pubmed.ncbi.nlm.nih.gov/24092765/
6. Iraki 2019: https://pubmed.ncbi.nlm.nih.gov/31247944/
7. Helms 2023: https://pubmed.ncbi.nlm.nih.gov/37914977/
8. O'Neill 2023: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10687135/
9. Mifflin accuracy: https://pubmed.ncbi.nlm.nih.gov/23631843/
10. Hall 2011: https://pubmed.ncbi.nlm.nih.gov/21872751/ and https://pmc.ncbi.nlm.nih.gov/articles/PMC3880593
11. InBody 770 against DXA: https://pubmed.ncbi.nlm.nih.gov/33483630/
12. InBody over a 4-week diet: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7739224/
