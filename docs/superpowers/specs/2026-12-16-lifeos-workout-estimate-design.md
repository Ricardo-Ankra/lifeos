# LifeOS: workout calorie estimate

Date: 2026-12-16
Status: approved by the owner in conversation, 2026-12-16. A small change, so this is a short design with no separate plan.

## Why

Workouts are entered by hand. The form needs the calories burnt, which the owner does not always have. Strava was to supply them, but it is dropped for now (see below).

## What

- Add workout and Edit workout get an **Activity** list. The default is "Not listed".
- With an activity chosen, the energy field can be left blank. The app then estimates the calories.
- With an activity chosen, the name can be left blank too. It becomes the activity's name.
- A typed figure always wins, and is not marked as an estimate.
- Estimated workouts carry the same "estimate" badge as estimated food.
- The chosen activity is stored. Editing an estimated workout shows the energy field blank, with the current estimate as its placeholder, so changing the minutes or the activity recalculates it.

## How

- Energy = MET x weight in kg x hours, rounded to the nearest 10 kcal. MET values come from the 2024 Adult Compendium of Physical Activities (pacompendium.com). Where it lists several efforts, the list uses the general or moderate one, so estimates lean low.
- The figure is gross, like a watch's. The forecast already takes off the baseline burn for those minutes.
- Weight is the latest weigh-in on or before the workout's day, or else the starting weight in Settings. With neither, the form asks for one or for the calories.
- An estimate above 5,000 kcal is refused, the same limit as a typed figure.
- No AI is involved.
- Schema: one nullable text column, `manual_workout.activity`. `is_estimate` already exists.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **Chosen** | Pick an activity from a list | Predictable, works with no AI, and the sources are published |
| | Work the activity out from the typed name | Less to tap, but a wrong guess is easy to miss |
| | Ask the AI | Uses the limited free AI requests for simple arithmetic |

## Strava dropped for now

Decided by the owner on 2026-12-16: workouts are entered by hand. Strava's API Agreement and Policy of 1 June 2026 require a paid subscription, limit cached data to seven days, and bar combining the data with other customer data or using it in connection with an AI app. Those rules conflict with the forecast, the kept history and the meal AI. If automatic workouts come up again, look first at the phone's own health store.
