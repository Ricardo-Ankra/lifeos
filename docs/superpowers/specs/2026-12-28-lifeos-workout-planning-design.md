# LifeOS: planning workouts, and consistency

Status: approved by the owner on 2026-12-29. Plan: `docs/superpowers/plans/2026-12-29-lifeos-workout-planning.md`.
Parent design: `2026-12-14-lifeos-design.md`. Build 2 of the workout tracker; build 1 is `2026-12-27-lifeos-gym-sessions-design.md`. Also builds on the workout estimate (`2026-12-16-lifeos-workout-estimate-design.md`), the week planner (`2026-12-15-lifeos-week-planner-design.md`) and the goal planner (`2026-12-27-lifeos-goal-planner-design.md`).

Items marked *(Claude's call)* were not decided by the owner and are open to correction. Items marked *(shown to the owner)* were Claude's proposals, played back on 2026-12-28 and not corrected. Items marked *(settled in the build)* were added or made more exact on 2026-12-29, while it was built, and are Claude's calls too.

## 1. Why

The owner asked for a workout tracker "to encourage consistency, and also track strength". Build 1 covers strength. This build covers consistency, and the owner's later request: "Plan Workouts, like we plan meals, and with each workout, we get an estimated calorie burn as well. So like we log meals, we log workouts".

Today the Week tab plans meals only. Nothing shows which workouts are coming, what they would do for the week, or how many weeks the owner has kept training.

Success for this build: on a Sunday the owner plans next week's training in a minute or two, sees what it would do for the week's result, completes each workout without entering it twice, and can see at a glance whether this week is on track and how long the run is.

## 2. Decided by the owner

- Workouts are planned like meals, each with an estimated burn.
- **A planned workout counts towards the week only once it is done.** The Week tab also shows a "with your planned workouts" line.
- **Consistency is a weekly number of workouts**, with a count of weeks in a row. Not planned against done, and not a daily streak.
- **Planned workouts are kept as their own list**, linked to the real workout once done (section 9).
- Training is a mix of weights, HIIT and cardio, mostly repeating, with changes.

## 3. Goals, non-goals, anti-goals

Goals: planning a repeated week takes a few taps; one action completes a workout; the forecast stays honest; the consistency figure rewards training, not planning.

Not in this build:

- Reminders or notifications, a routine that repeats by itself, and planning individual sets or weights. *(shown to the owner)*
- Runs, distances, Hyrox stations and sims (build 3).
- Suggested workouts, AI of any kind, calendar sync, sharing.

Anti-goals:

- **A better-looking week from a workout that has not happened.** A planned workout changes no figure except the lines in section 7.
- **Losing or refusing a gym session because of its plan.** A session is always saved, whatever has become of the plan it was started from.
- **Making a missed week feel like a telling-off.** The app states the count and the best run, and nothing more.
- Entering a workout twice.

## 4. Planning, on the Week tab

### 4.1 The Workouts panel

Each day on the Week tab gains a **Workouts** panel after the four meal times:

```
Workouts                                  +
  Legs        60 min · about 380 kcal     ⋯
  HIIT        30 min · about 290 kcal     ⋯
Also done: Walking, 40 min
```

- It shows even when the owner has no meals saved yet.
- "Also done" lists that day's workouts that no plan is linked to, so the day tells the whole story. *(Claude's call)*
- In the row of days at the top, a day with a workout planned or done carries a small mark, also read out by a screen reader. A skipped workout does not count for the mark. *(Claude's call)*
- **+** shows on today and later days, up to the 8 weeks ahead that meals allow. A day gone by has no +: a workout already done is logged on Today, as now. *(Claude's call)*

### 4.2 Adding

**+** opens a form in place. The owner chooses one of:

- **A gym session**, from the names of past sessions, latest first, or a new name.
- **An activity**, from the existing list of 24, with an optional name of their own.
- **Something else**: a typed name and a typed burn, as the Add workout form allows now.

The rest of the form is minutes, burn and days:

- For a gym session done before, minutes and effort (Normal or Hard) are filled in from the most recent session of that name. If that session's burn was typed in, as from a watch, that burn is filled in too. Otherwise the burn is estimated.
- A new gym session name, or an activity, asks for minutes. A new gym session also asks for effort, starting at Normal.
- A blank burn is estimated by the existing rule from activity, weight and minutes. The limits are those of the workout form: 1 to 1,440 minutes, 0 to 5,000 kcal.
- Day chips work as they do for meals, so one workout can go on several days of that week. Days gone by are not offered.

Two names count as the same when only capitals, spaces around or doubled inside them, or closing punctuation differ, as elsewhere in LifeOS. *(settled in the build)*

The same workout may be planned more than once on a day. The burn shown is the gross figure, the way a watch reports it, as for workouts now.

### 4.3 Changing, skipping, removing

**⋯** on a workout not yet done offers:

- **Change:** the day, the minutes and the burn. An estimated burn is a blank field with the estimate as a hint, so new minutes give a new estimate; only a typed burn is filled in. The workout edit form already does this. This is how a workout is moved, including a missed one. The new day is today or later, within the 8 weeks; the day can also be left as it is.
- **Skip:** the workout stays, marked "Skipped", with Undo. Allowed on any day, so the owner can skip ahead. *(Claude's call: meals can only be skipped on their day or later.)*
- **Remove.**

A skipped workout offers only Undo, so it is changed or removed after that. A done one is removed only once it is undone or its workout is deleted. *(settled in the build)*

### 4.4 Copy last week's workouts

When the week on screen has no planned workouts, is this week or later, and the week before had some, a button offers **Copy last week's workouts**.

- It copies the plan, as the meals button does: every workout planned last week, done, missed or skipped, on the same weekday. None arrives done or skipped.
- A gym session takes its figures from the most recent session of that name again; others keep their minutes and any typed burn, and estimates are worked out again.
- In the current week, workouts that would land on a day gone by are left out. If that leaves nothing, the button does not show.
- Workouts that were done without being planned are not copied. *(Claude's call)*
- A missed workout moved into next week counts as a planned workout there, so the button goes. Copying first and moving after gives both. *(Claude's call: copying into a week that already has workouts would need rules about duplicates.)*
- It is separate from the meals button, whose label becomes "Copy last week's meals". *(Claude's call)*

## 5. Doing a planned workout

### 5.1 On Today

Under the "Planned" meals, a **Planned workouts** panel lists the day's, when there are any:

```
Planned workouts
  Legs    60 min · about 380 kcal   [Start]      ⋯
  HIIT    30 min · about 290 kcal   [Mark done]  ⋯
```

The same buttons appear in the Week tab's panel for today and days gone by. A workout on a later day has no Start or Mark done; it can be changed to today first. *(Claude's call)*

### 5.2 A gym session

- **Start** opens the session screen with the most recent session of that name filled in, as choosing it from the list does now. A name with no past session starts empty with the name filled in. No list is shown in between.
- **Finish** saves the session as now and ticks off the plan, even if its name was changed during the session.
- While that session is in progress, the planned row says "In progress" in place of Start. Once finished but not yet sent, it says "Waiting to send". In both states the row has no ⋯. If the server refused the session, the row says "Couldn't be sent" with a Fix link, as Today's gym panel does. *(settled in the build)*
- If another session is already in progress, the existing message shows: finish or discard that one first.
- Opening or reloading the same page again after the session was finished or discarded does not start a second one. A saved copy of Today from before the session was sent can still offer Start: that opens a new session. The owner can discard it. If they finish it instead, it is saved as one not started from that plan. *(settled in the build)*
- On a day gone by, the button reads **Log** and opens the session screen for that day, which needs a connection as it does now.
- ⋯ also offers **Mark done without sets**, which works as in 5.3 and logs a plain weights workout under that name with the planned effort. *(Claude's call)*

If the plan was skipped by the time the session reaches the server, the session still ticks it off. If the plan was removed or is already done, the session is saved as one not started from a plan.

### 5.3 Any other workout

**Mark done** opens a short form with the planned minutes filled in, and the burn as in Change: a typed one filled in, an estimate as a hint in a blank field. Saving creates an ordinary workout on the planned day and ticks off the plan. A blank burn is estimated for the weight on that day. Doing it twice, or from two phones, makes one workout. If the plan was ticked off another way before a waiting Mark done is sent, no second workout is added. *(settled in the build)*

### 5.4 Logged without using the plan

When a workout is newly saved, by Add workout or as a gym session not started from a plan, LifeOS looks for a planned workout **on the same day** that is neither done nor skipped, and ticks off one that matches. It tries in this order, and takes the first in the order they are listed when several match *(Claude's call)*:

1. The same name, as in 4.2, whatever kind of workout was planned.
2. The same activity, for a planned activity only. The two weights activities count as the same here, so a gym session can tick off a planned "Weights".

So with both "Weights" and "Legs" planned, logging a session called Legs ticks off Legs. A planned gym session is only ever ticked off by its name.

Editing a workout later never ticks anything off or changes a link that exists. Planning a workout after a matching one was logged does not tick it off: it is taken as a second workout. *(Claude's call)*

### 5.5 Once done

- The row says **Done** and shows the real workout's minutes and burn. Tapping it opens the workout, or the gym session.
- The workout itself is in the day's entries as now.
- **Undo** depends on how it was ticked off *(Claude's call)*:
  - Mark done: the workout that Mark done created is deleted, as undoing a meal does.
  - Ticked off by itself (5.4): the workout stays and only the link goes.
  - Started from the plan: there is no Undo, so a tap can never delete a session's sets. Deleting the session from its own screen is the way, with its existing confirmation.
- Deleting the linked workout anywhere puts the plan back to not done.
- Undo and deleting the workout also drop a Mark done of it that is still waiting to be sent, so it is not marked done again. *(settled in the build)*
- A linked workout can be edited freely, its day included. The plan stays done on its own day.

### 5.6 Missed

Once its day is over (04:00, as everywhere in LifeOS), a planned workout that is neither done nor skipped says **Not done**. It adds nothing to any figure. From the Week tab or that day's view on Today it can still be logged, marked done, changed to a later day, skipped or removed.

The row goes by the day it is now, not the day the page was drawn. A saved copy of Today from the day before therefore shows that day's gym session as "Not done" with Log, never Start, which would date the session today. *(settled in the build)*

## 6. Consistency

### 6.1 The weekly number

- The owner sets **Workouts a week**, a whole number from 1 to 14, on the Progress tab. There is no default.
- Changing it applies to the current week and later ones. Finished weeks keep the number they had. Changing it twice in one week keeps the last. *(shown to the owner)*
- It can be removed, from the current week on. Weeks without a number are passed over: they neither add to a run nor break it. *(Claude's call)*

### 6.2 Counting

- Every logged workout counts as one, planned or not, gym session or activity, whatever its length. Two in a day count as two. *(shown to the owner)*
- A week is Monday to Sunday, by the workout's day. A workout logged for a day still to come counts once that day arrives.
- A planned workout counts only once done. A session waiting to be sent counts once it is sent, like its burn.
- **A run** is the number of weeks in a row that reached their number. The first week that can count is the one in which a number was first set.
- The current week joins the run as soon as it reaches its number. It cannot break the run until it is over. *(shown to the owner)*
- **Best** is the longest run so far, the current one included.
- Counts and runs are always worked out from the saved workouts, never stored. Logging a forgotten workout for a day gone by can therefore restore a run, and deleting one can shorten it.

### 6.3 Where it shows

On **Today**, near the week's status, for today only:

```
2 of 4 workouts this week · 3 weeks in a row
```

On **Progress**, a **Consistency** panel above Strength:

```
Consistency                         [Change]
2 of 4 workouts this week
3 weeks in a row. Best: 6
```

| State | Wording |
|---|---|
| No number set, Progress | "2 workouts this week", and "Set a weekly number". No run and no best, even from an earlier number *(settled in the build)* |
| No number set, Today | "2 workouts this week", or nothing when there are none |
| Number passed | "5 workouts this week, your number is 4" |
| No run | The run is left out; "Best: 6 weeks" stays on Progress if there is one |
| Run of one week | "1 week so far" |
| Current run is the best, from 2 weeks | "3 weeks in a row, your best yet" |

In Progress's list of past weeks, each week that had a number also says "3 of 4 workouts" *(Claude's call)*, or "5 workouts, your number was 4" when it was passed *(settled in the build)*.

## 7. The forecast

"To come" below means planned workouts of the week on screen, today or later, neither done nor skipped.

**Fat loss.** Under Projected on the Week tab:

```
Projected                      2,900 of 3,500 deficit
With your planned workouts     3,250 of 3,500 deficit
```

The figure is what Projected would say if every workout to come were already logged, by the existing rules. Those take the baseline burn for the workout's minutes off again, so the line rises by a little less than the burns shown on the rows.

**Maintain and Build muscle.** There a workout raises what the day may eat instead of moving the week's result, so the same place reads:

```
With your planned workouts     about 900 kcal more to eat this week
```

The figure is the rise in the days' goal intake if every workout to come were logged. On those two goals, a day on the Week tab with workouts to come also says "About 250 kcal more to eat once your workout is done" under its target, so food can be planned for it. The day's target itself does not change until then. *(Claude's call on the day's line)*

Both goals:

- The line shows only on the Week tab, and only when there is a workout to come and Projected is showing. When the added figure rounds to nothing, or the line would show the same figure as Projected, it is left out.
- The day's line on Maintain and Build muscle is for planning food, so it shows without Projected too. *(settled in the build)*
- It shows for later weeks as well as this one.
- **Nothing else reads planned workouts**: not the pace, So far, To finish, the shortfall or carry, the balance on Today, the minimum guard, macro targets, meal suggestions or goal check-ins.

## 8. Saving and connection

- Planning, changing, removing, copying, Undo and setting the weekly number need a connection, like planning meals. The existing offline note shows, except on Today's Planned workouts panel, which says "You're offline. Start, Mark done and Skip still work." *(settled in the build)* When the Planned meals panel above it is showing, its own note stands for both.
- **Start, Mark done and Skip on Today work without a connection.** Start uses the session screen and past sessions saved on the phone. Mark done and Skip wait and are sent later, like Confirm and Skip for meals, and the row says it is waiting. The form refuses wrong figures before anything waits. What waits for Mark done is the whole workout, so if the plan has gone by the time it is sent, the workout is saved without one and never dropped. *(Claude's call)* The one exception is a workout the server refuses as invalid, for example because the last weight was removed in between: it is dropped, as for meals, and the row shows it as not done. *(settled in the build)*
- **Log**, for a day gone by, needs a connection. Without one the offline page opens, and nothing is started or lost. *(settled in the build)*
- A gym session keeps which plan it came from through closing the app and waiting to be sent. Sessions already in progress or waiting on a phone when this build arrives must still open and send.
- Saving a workout and ticking off its plan happen together or not at all.
- With no weight known, the existing message asks for a weight or a typed burn.

## 9. Approaches

- **Planned workouts as their own list, linked to the real workout once done (chosen by the owner).** Works like the meal plan. The forecast cannot count a workout that has not happened, because it never reads the list. Copying last week suits training that mostly repeats. The most work of the three.
- **A "planned" mark on ordinary workouts.** Less to build, but everything that adds up workouts would have to leave the planned ones out, and one miss would flatter the deficit.
- **A fixed weekly routine that fills in every week.** The least effort week to week, but the owner changes things up and would often be correcting it. It could be added on top of the first later.

For consistency, planned against done and a daily streak were considered. The first shows nothing without a plan and rewards planning less. The second breaks on rest days.

## 10. Constraints

- The stack, components and tokens already in `apps/web`, following `DESIGN.md`. South African English, no em or en dashes in any copy.
- Phone first and one-handed: touch targets at least 44 px, and no state shown by colour alone.
- Everything is the owner's own data, scoped by user, with no outside service.
- The database change only adds. It is migration 0014: fibre took 0013 while this was being built. *(settled in the build)*
- The forecast rules do not change. Section 7's figures come from running the existing rules a second time with the workouts to come added.
- The service worker saves the session screen when it is installed, which a phone does the first time and whenever the worker itself has changed, and saves it again each time Start or Fix opens the screen with a connection. So Start works on weak or no signal though the session screen was never opened before. When that saving fails, takes over 10 seconds or finds LifeOS signed out, the worker still installs and the old copy stays. Its `CACHE` name does not change, because everything saved can still be used: a new name would clear the saved Today, which would then need a connection once. The saved session screen also answers the address that starts a plan. *(settled in the build)*

## 11. Left to the builder

Table layout, including how the weekly number's history is kept and how a link records the way it was ticked off; how the plan's id travels with a session; the exact form layout and how it shares code with Add workout; the look of the mark on the day row; wording beyond what is quoted; the order of tasks. Tests follow the project's pattern: unit tests for the run rules, the matching and the server; e2e for planning a week, completing it by each route and seeing Progress change; and PWA e2e for starting a planned session and marking one done offline.
