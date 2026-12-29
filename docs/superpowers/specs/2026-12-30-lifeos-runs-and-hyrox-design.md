# LifeOS: runs and Hyrox

Status: built on 2026-12-30 on branch `runs-and-hyrox`. On 2026-12-30 the owner asked to skip the design questions ("All sessions, please just dive in"), so this note records what was built. It was not approved before the build.
Build 3 of the workout tracker. Builds on `2026-12-27-lifeos-gym-sessions-design.md` and `2026-12-28-lifeos-workout-planning-design.md`.

## Said by the owner

- They want to track 5 km and 10 km bests, a best for each Hyrox station and a full sim, "not an exhaustive list", to be motivating.
- They get their times from Strava or their stopwatch.
- All kinds of session count: full distances, shorter pieces and other weights.

Everything below is Claude's call.

## Approaches

1. **Type results in afterwards (built).** Needs nothing from outside.
2. Connect Strava. Its API policy of 1 June 2026 forbids keeping data for more than seven days (6.2) and combining it with other data (5.4), and an app needs a paid subscription. Bests could not be kept.
3. Time sessions inside LifeOS. The owner already has a stopwatch, and an iPhone web app stops when the screen locks.

## What it does

- **One screen, `/timed`**, from Add workout on Today, from All runs and Hyrox on Progress, or from a planned run or Hyrox ("Log with times"). It logs a run, a Hyrox session (any mix of stations and runs) or a full sim.
- **A workout like any other.** It counts once towards the deficit and the weekly number, and ticks off its plan. No forecast rule changed. A run is estimated by its pace (Running, Jogging or Brisk walking), a session or sim as HIIT. A typed burn wins.
- **Like against like.** A station's best belongs to its distance or reps and its weight. A sim's belongs to its division. A sim's splits count at the race distances and that division's weights.
- **Runs** are timed over 1, 5 and 10 km, a half marathon and a marathon. A run counts for a distance it covers with up to 3 per cent to spare, never for one it falls short of. The fastest part of a longer run can be typed in from Strava.
- **New best** is said only when an earlier time was beaten, as for gym sets.
- **Earlier times**, from before LifeOS, count for bests and not as workouts.
- What is typed stays on the phone until it is saved, one draft for each page. Saving needs a connection. Saving again after a lost answer saves over the first, so nothing is logged twice.
- Jogging and Running now count as the same activity when a workout is matched to a plan. The exact one is ticked first.

Race figures are from the HYROX singles rulebook, season 26/27, sections 4.1 and 8.

## Data

Migration 0015 adds `timed_session` (one a workout, with its kind) and `timed_result` (one a time). It changes no existing table. Bests are always worked out from the times, never stored.

## Not built

A stopwatch, Strava or watch import, sending while offline, doubles and relay, targets and pace predictions.
