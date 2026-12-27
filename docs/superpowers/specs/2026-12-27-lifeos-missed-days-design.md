# LifeOS: missed and bad days

Date: 2026-12-27. Status: approved by the owner 2026-12-27. Size: small change.

First of three builds from the owner's feedback of 2026-12-27. The goal planner and fibre follow, each with its own design.

## Why

A past day with less than the minimum logged counts as if the owner ate the minimum or the goal intake, whichever is higher. Both sit below the burn, so a day with nothing logged earns a deficit. The owner says that is wrong more often than not: days go unlogged because they went badly.

Example (man, 35, 1.80 m, 80 kg, 1 kg a week): burn 2,106, minimum 1,755. An empty day earns 351 kcal of deficit today. It should earn none.

## Goals and non-goals

Goals
- An unlogged or barely logged past day earns no deficit unless the owner says otherwise.
- One tap marks a past day as worse than its log shows.
- The week, the pill, To finish and Progress all follow the same figure.

Non-goals
- Rating today or days ahead. Today keeps its live figures; it can be rated from 04:00 the next morning.
- Guessing the macros of a rated day. Macros stay as logged.
- Changing how planned meals count. Planned meals nobody confirmed still count as eaten (the owner's decision of 2026-12-14), and the day can be rated if that is wrong.

## Approaches

- A. Unlogged days count as no deficit. Simple, but too kind to a blowout.
- B. Unlogged days count at a fixed surplus. Stricter, but wrong when the owner ate normally and forgot to log.
- C. **Chosen by the owner.** No deficit by default, plus a one-tap rating.

## Design

What a past day's intake counts as. "Burn" is the whole day's burn, workouts included. "Logged" is food logged plus planned meals not skipped.

| Rating | Counts as |
|---|---|
| None, logged at or above the minimum | what was logged |
| None, logged below the minimum | the burn, so no deficit |
| As logged, at or above the minimum | what was logged |
| As logged, below the minimum | the minimum or the goal intake, whichever is higher (today's rule) |
| Normal | the burn |
| Big | the burn plus 500 kcal |
| Blowout | the burn plus 1,000 kcal |

- Normal, Big and Blowout never count less than what was logged.
- "At or above the minimum" means the minimum as shown, which is rounded to 10. A log within 5 kcal of the exact figure reaches it.
- Once the goal intake is eaten and it is below the minimum, Today says that stopping there counts as no deficit unless the day is rated As logged.
- "As logged" keeps an honest light day from losing its deficit. It is offered only when something is logged; if every entry is later removed, the day goes back to having no rating.
- 500 and 1,000 are starting guesses, not research figures. They are kept in one place so they are easy to change.
- A rating can be changed at any time, in closed weeks too.

On a past day, under the day's total:

```
No deficit
Target deficit 1,100   Eaten 640   Burnt 2,110
Only 640 kcal logged, so this day counts as no deficit.

How did this day really go?
[ As logged ] [ Normal ] [ Big ] [ Blowout ]
Normal is about what you burnt. Big is 500 kcal over, Blowout 1,000 over.
```

- The choice in force is shown selected, including the automatic one: As logged, or Normal for a day below the minimum.
- Amounts show in the owner's unit (kcal or kJ).
- The existing notes on Today and Progress link to the first day still counted on the automatic rule: "2 days have less than your minimum logged and count as no deficit." Rating a day removes it from the note.
- A finished week on Progress says how many days were counted without a full log. A week with no food and no ratings still says "No food logged".

## Effects to know about

- The rule applies to past weeks as well, so their final figures on Progress will drop. Amounts already carried into a week do not change.
- A missed day makes the rest of that week harder: To finish and "short this week" go up. That is the point, and the minimum still holds.
- A workout logged on a day counted as Normal earns no deficit, because the day is taken to have eaten back the whole burn.

## Left to the builder

- Storage: one rating per owner per day in its own table. The next migration number is 0009.
- Rating needs a connection and says so when offline, as logging does.
- Names, exact wording and styling, within the existing panel style and 44 px tap targets.

## Testing

- Unit: every row of the table, logged above the rated figure, As logged with entries later removed, workouts on a rated day, the pill, To finish, shortfall and Progress wording, kJ.
- Server: only the owner's own past days can be rated; today and later are refused.
- E2e: an empty past day shows no deficit; Blowout changes the day and the week strip; As logged restores the deficit on a light day.
