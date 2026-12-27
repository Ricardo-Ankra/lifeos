# LifeOS: gym sessions and strength bests

Status: draft for the owner's approval, 2026-12-27.
Parent design: `2026-12-14-lifeos-design.md`. Builds on the workout estimate (`2026-12-16-lifeos-workout-estimate-design.md`) and the "today" model (`2026-12-18-lifeos-one-today-design.md`).

Items marked *(Claude's call)* were not decided by the owner and are open to correction.

## 1. Why

The owner wants a workout tracker "to encourage consistency, and also track strength", something "cool to track and motivating as well". They named 1 rep max on a set of exercises, most consecutive pull-ups, 5 km and 10 km bests, each Hyrox station and a full Hyrox sim, and said the list is not complete.

LifeOS today knows a workout only as an activity, minutes and calories. There is nowhere to put a weight or a rep, and Progress shows no training.

The tracker is three builds, in this order. Each is usable on its own and gets its own design:

1. **Gym sessions, with strength and pull-up bests (this document).**
2. Planning workouts, and consistency.
3. Runs and Hyrox.

Success for this build: the owner logs a whole weights session on the phone while training, sees what to beat for each exercise, is told when a set is a new best, and never enters the workout a second time for the weekly deficit.

## 2. Decided by the owner

- **Every set is logged**, not only records or key results.
- Training is a mix of weights, HIIT and cardio. Weights sessions mostly repeat, with changes.
- **A session starts from the last matching session**, filled in with last time's figures. The changed version is what the next one starts from. No routines to set up.
- **The live session stays on the phone until Finish**, then goes to the server in one piece, or waits for a connection.
- Workouts will later be planned like meals, with an estimated burn. A planned workout will not count towards the deficit until it is done (build 2).

## 3. Goals, non-goals, anti-goals

Goals: fast logging between sets with one hand; last time's figures beside each exercise; bests that are honest about being lifted or estimated; one entry that also feeds the weekly deficit.

Not in this build:

- Planning, targets, streaks and any consistency view (build 2).
- Runs, distances, Hyrox stations and sims (build 3). HIIT and cardio stay on the current Add workout form.
- Routines, programmes, suggested weights, AI of any kind.
- Rest timer, exercises held for time (planks, carries), effort ratings, supersets, warm-up marks, pounds, exercise pictures. *(Claude's call: all can be added later without redoing this.)*

Anti-goals:

- Losing a set. A locked phone, a closed app, no signal or a refused save must never lose a session silently.
- Calling an estimate a record. A figure worked out from a set of five is always labelled as estimated.
- Changing any forecast rule. A session reaches the forecast only as an ordinary workout.

## 4. What the owner sees

### 4.1 Starting, on Today

Add workout keeps its form and gains a first button, **Start a gym session**, which opens the session screen (`/gym`). It is a full screen of its own without the bottom tabs, with a Back link to Today. Leaving it does not end the session. *(Claude's call. The owner chose no sixth tab on 2026-12-21.)*

With no session in progress, the screen lists past sessions, one row per name, latest first:

```
Start a session
  Chest and triceps    Mon 21 Dec · 6 exercises   >
  Legs                 Sat 19 Dec · 5 exercises   >
  [Start empty]
```

Choosing a row copies that session's exercises in order, with its sets filled in but not ticked. Names match without regard to capitals or outer spaces.

While a session is in progress, Today shows a line above the quick actions, "Chest and triceps, 32 min · Continue", and Start a gym session opens it. There is one session in progress at a time, live or for an earlier day. Asking for another says "Finish or discard Chest and triceps first" with a link to it. *(Claude's call.)*

### 4.2 The session screen

```
Chest and triceps              32 min
-------------------------------------
Bench press        last: 80 kg x 5, 5, 4
  1   [80  ] kg  [5 ]  (tick)
  2   [82,5] kg  [5 ]  (tick)  New best
  3   [80  ] kg  [5 ]  ( )
  + Add set
Pull-ups                 last: 9, 8, 6
  1   + [    ] kg  [9 ]  ( )
  + Add set
+ Add exercise
[Finish]
```

- Ticking a set records it. If the figures are right, one tap is all it takes. Ticking again unticks it. Weight and reps can be changed before or after.
- Weight accepts a comma or a point, following the app's rule for figure fields. It is from 0 to 500 kg. Reps are a whole number from 1 to 200.
- Add set copies the set above it. A set can be removed. An exercise can be removed, moved up or down, or added.
- "Last" shows the sets from the most recent session that had that exercise, under any session name.
- The name can be changed at any time. An empty session is called "Gym session" until it is named.
- **Discard** asks for confirmation, then drops the session.

### 4.3 Exercises

Add exercise is a search box over the owner's exercises, most recently used first, and a starter list of about 40 common ones in the code. Typing a name that is not there offers to add it, asking which kind it is:

- **Weighted:** weight and reps. A barbell counts with its bar; dumbbells count as the weight of one. The exercise shows this as a short hint. *(Claude's call.)*
- **Bodyweight:** reps, plus an added weight that may be blank. Pull-ups, chin-ups, dips and push-ups start as this kind. Band or machine-assisted pull-ups are a separate exercise, so they never count as a pull-up best. *(Claude's call.)*

Two exercises cannot have the same name, ignoring capitals and outer spaces. An exercise can be renamed, and its history follows. Its kind is fixed once it has sets. Adding an exercise works offline: it is created on the server when the session is sent, or matched to one of the same name.

### 4.4 Finish

Finish opens a short panel in place:

- **Minutes**, filled in with the time from the start to the last ticked set (at least 1), because it is easy to forget to tap Finish. It can be changed.
- **Effort:** Normal or Hard, which picks the existing "Weights" or "Weights, hard effort" activity. *(Claude's call.)*
- **Burnt (kcal)**, blank for an estimate, exactly as on the workout form.
- When sets are not ticked: "2 sets aren't ticked and won't be saved."

Save sends the session. With no ticked set, Finish is off and Discard is the way out.

Afterwards the owner sees a summary: sets, minutes, burn, and each new best by name. Without a connection the summary still shows, with "Waiting to send", and the burn reads "worked out once sent" unless it was typed.

### 4.5 On Today, afterwards

The session is one workout row in the day's entries, with its name, minutes and burn. Tapping it opens the finished session, where sets, name, minutes, effort, burn and day can be edited, or the session deleted after a confirmation. Deleting takes its sets, its workout and any bests that came from it. It does not open the short workout form that other workouts use, so the two can never disagree. Editing a finished session needs a connection, does not use the place of the session in progress, and shows no "New best" marks. *(Claude's call.)*

A finished session not yet sent shows on Today as "Chest and triceps · Waiting to send", outside the balance, because the server does not know about it yet.

### 4.6 A session on an earlier day

In a past day's view the button reads **Log a gym session**. It opens the same screen for that day, without the running clock, and Finish asks for the minutes. Past sessions to copy, "last" and "New best" all look only at sessions up to that day, so logging Tuesday on a Friday never copies or compares with Friday. Opening the screen for an earlier day needs a connection; once open, it is kept and sent like any other session. This keeps to the rule that anything on Today can be done for a day gone by. *(Claude's call.)*

### 4.7 Bests, on Progress

A **Strength** panel sits under Weight. It lists exercises with at least one set or earlier best, latest first, up to five, then "All exercises". Each row has one main figure and its date:

```
Strength
  Bench press     95 kg   estimated 1 rep max    21 Dec
  Pull-ups        12 reps  in one set             18 Dec
  All exercises  >
```

Tapping one opens its page: its bests, a line of its main figure by session (the way the weight line is drawn), and its past sessions with their sets. An empty panel says "Log a gym session and your bests show here." and still has the All exercises link.

**All exercises** is a search over the owner's exercises and the starter list, and can add a new one. Any of them opens its page, so an earlier best can be put in before the exercise has ever been logged. *(Claude's call.)*

On the exercise page, **Add an earlier best** takes a weight, reps and a date from before the owner used LifeOS. It counts for bests but is not a session, a workout or "last time", and it can be deleted. *(Claude's call: otherwise the first weeks would announce "bests" the owner passed long ago.)*

## 5. How bests work

| Kind | Best | Rule |
|---|---|---|
| Weighted | Tested 1 rep max | Heaviest set of exactly 1 rep |
| Weighted | Estimated 1 rep max | Highest of weight x (1 + reps / 30) over sets of 2 to 10 reps, shown to the nearest 0.5 kg |
| Weighted | Heaviest set | Heaviest weight for any reps, shown with its reps |
| Bodyweight | Most reps in one set | Most reps, with or without added weight |
| Bodyweight | Heaviest added weight | Heaviest added weight, shown with its reps |

- The formula is Epley's. Sets above 10 reps are left out because the estimate gets unreliable there. *(Claude's call.)*
- The main figure for a weighted exercise is the higher of tested and estimated, labelled as whichever it is. With neither (only sets above 10 reps), it is the heaviest set. For bodyweight it is most reps.
- Bests are always worked out from the saved sets, never stored, so correcting a typing mistake corrects the best.
- **New best** shows on a ticked set that beats the standing figure of the same kind for that exercise, counting earlier sets in the same session and earlier bests the owner put in. There must be a figure from before the session to beat. An exercise's first session therefore shows none unless an earlier best was put in, and a first light single after months of fives is not announced as a 1 rep max. A tie is not a best. *(Claude's call.)*
- "Earlier" and "last" go by the session's day, then by when it started. A session logged for an earlier day comes after any already on that day. A set that beats more than one shows once, naming the tested 1 rep max first, then estimated, then heaviest; for bodyweight, reps first.
- The estimated best is compared before rounding, and called new only when it is at least 0.5 kg higher.
- On the phone, "New best" uses the figures loaded with the page plus any finished sessions still waiting to be sent. The server's figures decide what Progress shows.

## 6. Saving and connection

- The session in progress is written to the phone on every change, and is there after the app is closed or the phone restarts.
- `/gym` opens without a connection from the copy last loaded, like Today and Progress, with the exercises, past sessions and bests it had then. Reaching it from Today by tapping must work offline too.
- A finished session waits on the phone and is sent when there is a connection and LifeOS is open. More than one can wait. Until they are sent, waiting sessions count as history on the phone: for the sessions to copy, "last", "New best" and any exercises added in them. The rules in section 5 must therefore give the same answers on the phone and on the server.
- Each session gets its id on the phone. Sending the same one twice saves it once.
- If the server refuses a session, it stays on the phone, Today says so, and it can be opened, corrected and sent again. This differs from the current offline queue, which drops refused changes.
- The session, its sets and its workout are saved together or not at all.
- The session's day comes from when it started, using the app's 04:00 day boundary, even if it is sent the next day.
- An estimated burn uses the weight on that day, as workouts do now. With no weight known, the refusal message is the existing one asking for a weight or a typed figure.
- If the phone's storage is blocked or full, the session screen says that the session will be lost if the app closes.

## 7. Approaches

- **The session lives on the phone until Finish (chosen by the owner).** Instant ticks, bad signal does not matter, one thing to send. A session cannot be seen half-done on another device, and losing the phone mid-session loses it.
- **Each set is sent as it is ticked.** Allows switching devices mid-session, but every tick needs queueing, ordering and conflict handling, for something rarely used.
- **Set lines on the Add workout form.** The smallest build, but everything is typed from memory afterwards with no last time to beat, which works against why the owner wants it.

For starting a session, named routines with days were considered. The owner's sessions mostly repeat but change, so copying the last one keeps itself current. Planning in build 2 will use these same session names.

## 8. Constraints

- The stack, components and tokens already in `apps/web`, following `DESIGN.md`. South African English, no em or en dashes in any copy.
- Phone first and one-handed: touch targets at least 44 px, and "New best" never shown by colour alone.
- Everything is the owner's own data, scoped by user, with no outside service.
- Another branch (goal planner) is in progress and touches the profile and the forecast. This build should stay out of both, and take the next free migration number when it is merged.
- The service worker's `CACHE` name must change with its rules.

## 9. Left to the builder

Table layout, including how an earlier best is stored; how the phone stores and sends sessions, and whether that shares code with the current queue; the starter exercise list; component structure; exact wording beyond what is quoted; the order of tasks. Tests follow the project's pattern: unit tests for the best rules and the server, e2e for a session from start to Progress, and PWA e2e for finishing offline and sending later.
