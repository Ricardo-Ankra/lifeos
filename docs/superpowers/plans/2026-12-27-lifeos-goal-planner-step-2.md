# Goal planner, step 2: maintenance and muscle gain Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner choose Maintain or Build muscle on the Goal screen, and have Today, Week, Progress and Eating out judge the day and week by that goal.

**Architecture:** Every goal keeps one signed weekly figure: positive for fat loss, zero for maintenance, negative for gain. The forecast learns the goal's kind and, for maintenance and gain, gives each day its own intake target (workouts included) and an average against the burn in place of pace, shortfall and carry. The fat-loss path through the forecast and its wording is left alone.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-lifeos-goal-planner-design.md`, mainly "Maintenance and muscle gain in the day and week" and "The Goal screen". This plan covers build step 2 only.

## Global Constraints

- Work on branch `goal-planner-step-2`. Paths are relative to `apps/web`. Run commands from `apps/web`.
- No migration: the `goal` table already holds all three kinds. No check-ins, burn adjustment or suggestions (step 3).
- Fat loss must not change: every existing fat-loss test keeps its expected figures and wording. Tests may only gain a `kind` argument or a renamed field.
- 7,700 kcal per kg. Recommended gain 0.25% of body weight a week. Own date for a gain from 0.1 kg to 0.5% of body weight a week. Target at least 0.5 kg above the weight now.
- Protein per kg: fat loss 2.0 g, maintenance 1.6 g, gain 1.8 g. Fat 0.8 g per kg for all. Carbs are the rest. Macros typed in Settings win.
- For maintenance and gain a week is on target within 100 kcal a day of the target. No carry, no "short this week", no "To finish".
- Days roll over at 04:00: "today" is always `logDayFor(now)`.
- Energy shows in the owner's unit, rounded to 10. Typed figures go through `typedNumber`.
- Copy: South African English, no em or en dashes, plain words. Tap targets at least 44 px (`min-h-11`).
- Never put `DATABASE_URL` in `.env.local`. The repo is public: no personal figures in tests beyond the worked example.
- Run unit tests with `--maxWorkers=4`. Only one e2e run at a time on this computer (port 3100).
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push.

## Where this plan settles the design

1. **Today never says "under your burn".** The design counts today at no less than its goal intake, so its example headline "40 kcal under your burn today" cannot occur. Today reads "At your burn today" until food passes it. A day gone by can read "40 kcal under your burn".
2. **A weight to hold must be within 3 kg of the weight now.** Otherwise "hold 72" at 80 kg would feed the burn for good and never get there. The message points to the other two goals.
3. **Reaching a target now says what to do:** "You have reached 72 kg. Change your goal to Maintain to hold it."
4. **A mis-tap can be undone the same day.** Going from fat loss to Maintain and back on one day keeps the original starting weight.
5. **Eating out drops "sets the week back"** for these goals, because the rest of the week does not make up for a day.
6. **A minimum above the day's goal intake becomes the day's target**, with one line saying so. This is rare: it needs a typed minimum above the burn.

## Review Focus

1. Changing from fat loss to maintenance mid-week with a carry already stored: the carry counts for nothing, no carry line shows, and changing back brings it back. (Task 3)
2. Switching kind and back on the same day: the starting day and weight survive. (Task 3)
3. A workout logged on a maintenance day: the room, the carbs target, the meal suggester and Eating out all rise by the same amount. (Tasks 2 and 3)
4. A gain week with a missed day: that day counts at the burn, with no surplus, and the note says so without the word "deficit". (Task 4)
5. Past fat-loss weeks viewed after changing to gain: they keep their deficit wording and result. (Task 3)

## Files

| File | Job |
|---|---|
| `src/domain/goal.ts` | signed weekly pace, finish day for a gain |
| `src/domain/targets.ts` | macros per kind |
| `src/domain/goal-plan.ts` | limits and card figures for gain and maintenance |
| `src/domain/forecast.ts` | the day's own intake target, the average against the burn |
| `src/domain/macros.ts` | week summary against a target per day |
| `src/server/week.ts`, `src/server/goals.ts` | the week by kind; saving all three kinds |
| `src/components/balance-text.ts` (new) | all day and week wording for maintenance and gain |
| `src/components/forecast-strip-lines.ts` | hands over to `balance-text.ts` for those kinds |
| `src/components/goal-text.ts`, `src/app/(app)/goal/` | goal wording, sources and the Goal screen |

---

### Task 1: Pace, macros and plans per kind

**Files:**
- Modify: `src/domain/goal.ts`, `src/domain/targets.ts`, `src/domain/goal-plan.ts`
- Test: `src/domain/goal.test.ts`, `src/domain/targets.test.ts`, `src/domain/goal-plan.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // goal.ts
  export const RECOMMENDED_GAIN_PERCENT = 0.25;
  export const MAX_GAIN_PERCENT = 0.5;
  export const MIN_GAIN_KG = 0.1;
  /** kg a week the goal takes off: positive for fat loss, 0 for maintenance, negative for a gain. */
  export function lossKgPerWeek(g: Pick<GoalVersion, 'kind' | 'paceKind' | 'paceValue'>, weightKg: number): number;
  export function finishDay(g: Pick<GoalVersion, 'kind' | 'paceKind' | 'paceValue'>, weightKg: number, targetKg: number, today: Day): Day;
  // targets.ts
  export function defaultMacros(weightKg: number, intakeKcal: number, kind: GoalKind): Macros-shaped;
  // goal-plan.ts: FatLossPlan is renamed WeightPlan; PlanOption gains `kind`
  export function planMuscleGain(ctx: GoalContext, input: { targetWeightKg: number | null; targetDay: Day | null }): WeightPlan;
  export type HoldPlan = { targetError: string | null; hold: { burnKcal: number; eatKcal: number; macros: PlanOption['macros'] } | null };
  export function planMaintenance(ctx: GoalContext, targetWeightKg: number | null): HoldPlan;
  ```
- `paceKgPerWeek` stays as it is: the size of the change, with the 1 kg cap. For a gain `deficitKcal` is negative, `fromFoodKcal` and `fromExerciseKcal` are 0 and `warning` is null.

- [ ] **Step 1: Write the failing tests**

```ts
// goal.test.ts (existing finishDay calls gain kind: 'fat_loss')
it('signs the weekly pace by kind', () => {
  expect(lossKgPerWeek({ kind: 'fat_loss', ...fixed(1) }, 80)).toBe(1);
  expect(lossKgPerWeek({ kind: 'maintenance', ...fixed(0) }, 80)).toBe(0);
  expect(lossKgPerWeek({ kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25 }, 80)).toBeCloseTo(-0.2, 10);
});
it('finds the finish day of a gain', () => {
  const g = { kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25 } as const;
  expect(finishDay(g, 80, 82, '2026-12-27')).toBe('2027-03-07'); // 70 days
  expect(finishDay({ kind: 'muscle_gain', ...fixed(0.25) }, 80, 82, '2026-12-27')).toBe('2027-02-21');
  expect(finishDay(g, 82, 82, '2026-12-27')).toBe('2026-12-27');
});

// targets.test.ts (existing calls gain 'fat_loss')
it('sets protein by the kind of goal', () => {
  expect(defaultMacros(80, 2106, 'maintenance')).toEqual({ proteinG: 128, fatG: 64, carbsG: 255 });
  expect(defaultMacros(80, 2326, 'muscle_gain')).toEqual({ proteinG: 144, fatG: 64, carbsG: 294 });
});

// goal-plan.test.ts, with the worked example's ctx
it('gives both plans for a gain from 80 to 82 kg in 8 weeks', () => {
  const { recommended, own } = planMuscleGain(ctx, { targetWeightKg: 82, targetDay: '2027-02-21' });
  expect(recommended).toMatchObject({ kind: 'muscle_gain', finishDay: '2027-03-07', fromExerciseKcal: 0, warning: null,
    macros: { proteinG: 144, fatG: 64, carbsG: 294 } });
  expect(recommended!.deficitKcal).toBeCloseTo(-220, 6);
  expect(recommended!.eatKcal).toBeCloseTo(2326, 6);
  expect(own!.paceValue).toBeCloseTo(0.25, 10);
  expect(own!.eatKcal).toBeCloseTo(2381, 6);
});
it.each([
  [80.4, null, 'Choose a target at least 0.5 kg above your weight now (80 kg).'],
  [NaN, null, 'Enter a target weight in kg.'],
])('refuses a gain target of %s', (target, day, message) => {
  expect(planMuscleGain(ctx, { targetWeightKg: target, targetDay: day }).targetError).toBe(message);
});
it.each([
  ['2027-01-30', 'That is faster than 0.5% of your weight a week. The earliest date is 31 Jan 2027.', '2027-01-31'],
  ['2027-05-17', 'That is slower than 0.1 kg a week. The latest date is 16 May 2027.', '2027-05-16'],
])('refuses a gain date of %s and offers another', (day, text, offer) => {
  expect(planMuscleGain(ctx, { targetWeightKg: 82, targetDay: day }).dateError).toEqual({ text, offer });
});
it('accepts a gain at both edges', () => {
  for (const day of ['2027-01-31', '2027-05-16']) {
    expect(planMuscleGain(ctx, { targetWeightKg: 82, targetDay: day }).own).not.toBeNull();
  }
});
it('plans maintenance at the burn, within 3 kg of the weight now', () => {
  expect(planMaintenance(ctx, 80)).toEqual({ targetError: null,
    hold: { burnKcal: 2106, eatKcal: 2106, macros: { proteinG: 128, fatG: 64, carbsG: 255 } } });
  expect(planMaintenance(ctx, 77).targetError).toBeNull();
  expect(planMaintenance(ctx, 76.9)).toEqual({ hold: null,
    targetError: 'That is more than 3 kg from your weight now (80 kg). Choose Lose fat or Build muscle to get there first.' });
  expect(planMaintenance(ctx, null)).toEqual({ targetError: null, hold: null });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/domain/goal.test.ts src/domain/targets.test.ts src/domain/goal-plan.test.ts`
Expected: FAIL, the new functions are not exported.

- [ ] **Step 3: Implement**

`planFatLoss` and `planMuscleGain` share one body that takes the target check, the date limits and the recommended pace. A percent gain takes `ln(target / weight) / ln(1 + percent / 100)` weeks. `targets.ts` imports `GoalKind` as a type only. Pass `'fat_loss'` at the two existing `defaultMacros` callers for now (`week.ts`, Settings); Task 3 changes them.

- [ ] **Step 4: Run them and see them pass**, then `pnpm tsc --noEmit`. Expected: PASS, no type errors.

- [ ] **Step 5: Commit** `feat(goal): pace, macros and limits for maintenance and muscle gain`

---

### Task 2: The forecast by kind

**Files:**
- Modify: `src/domain/forecast.ts`
- Test: `src/domain/forecast.test.ts` (and `kind: 'fat_loss'` in the builders of `forecast.test.ts` and `forecast-strip.test.ts`)

**Interfaces:**
- Produces:
  ```ts
  // WeekInput and WeekForecast both gain:
  kind: GoalKind;
  // DayResult gains:
  /** What this day can eat and still meet its goal. Fat loss: the week's goalIntake. Else workouts included, and never under the minimum. */
  goalIntake: number;
  // WeekForecast gains, null for fat loss:
  balance: WeekBalance | null;
  export type WeekBalance = {
    target: number;          // intake over the burn a day the goal asks for: 0, or the surplus
    average: number | null;  // the same, averaged over days gone and today; null before the week starts
    days: number;            // how many days that average covers
    projected: number;       // the same over the whole week
  };
  // DayOutlook gains `kind`. For maintenance and gain, goalIntake is the day's own and guardGap is
  // how far the minimum lifted it, or null.
  export const ON_TARGET_KCAL = 100;
  /** Within 100 kcal a day of the target, judged on the figure as shown (rounded to 10). */
  export function onTargetBalance(overTargetKcal: number): boolean;
  ```

Rules for maintenance and gain, all inside `computeWeekForecast` so no caller can get them wrong:
- `carryInKcal` is ignored; `shortfall` and `daysToFinish` are 0; `perDayNeeded`, `intakeNeeded` and `recommendedIntake` are null; `floorBinds` is false.
- A day's `goalIntake` is `max(f.goalIntake + net exercise, floorKcal)`. Today and days ahead count at `max(committed, that)`.
- A past day goes through `countPastDay` with `goalIntake: floorKcal`, so a light day rated As logged counts at the minimum.

- [ ] **Step 1: Write the failing tests**

```ts
describe('maintenance and muscle gain', () => {
  const now = new Date('2026-12-16T10:00:00Z'); // Wed 12:00
  const [MON, TUE, WED] = ['2026-12-14', '2026-12-15', '2026-12-16'];
  const run = (kind: 'maintenance' | 'muscle_gain', o: Overrides = {}) =>
    computeWeekForecast({ ...week({ now, ...o }), kind, goalDeficitKcal: kind === 'maintenance' ? 0 : -1540 });

  it('averages days gone and today against the burn', () => {
    const { balance } = run('maintenance', { food: { [MON]: [3150], [TUE]: [3110] } });
    expect(balance).toMatchObject({ target: 0, days: 3 });
    expect(balance!.average).toBeCloseTo(160 / 3, 6);
    expect(balance!.projected).toBeCloseTo(160 / 7, 6);
  });
  it('counts a missed day at the burn, so a gain week loses that surplus', () => {
    const { balance } = run('muscle_gain', { food: { [MON]: [3270] } });
    expect(balance!.target).toBeCloseTo(220, 6);
    expect(balance!.average).toBeCloseTo(440 / 3, 6); // 220, 0, 220
    expect(balance!.projected).toBeCloseTo(1320 / 7, 6);
  });
  it('raises the day’s target by a workout’s net burn, that day only', () => {
    const f = run('maintenance', { exercise: { [WED]: [[600, 1]] }, food: { [WED]: [2650] } });
    const net = netExerciseKcal({ kcal: 600, hours: 1 }, 3050);
    expect(f.days[2].goalIntake).toBeCloseTo(3050 + net, 6);
    expect(f.days[3].goalIntake).toBeCloseTo(3050, 6);
    expect(dayOutlook(f, 2)).toMatchObject({ kind: 'maintenance', target: 0, guardGap: null });
    expect(dayOutlook(f, 2).room).toBeCloseTo(400 + net, 6);
    expect(dayOutlook(f, 2).deficit).toBeCloseTo(0, 6);
  });
  it('has no carry, shortfall or To finish, whatever was eaten', () => {
    const f = run('maintenance', { food: { [MON]: [9000] }, carryInKcal: 500 });
    expect(f).toMatchObject({ targetDeficit: 0, shortfall: 0, daysToFinish: 0, perDayNeeded: null, recommendedIntake: null });
  });
  it('counts a light day rated As logged at the minimum', () => {
    const f = run('muscle_gain', { food: { [MON]: [1000] }, rating: { [MON]: 'as_logged' } });
    expect(f.days[0].intake).toBe(1600);
  });
  it('aims for the minimum when it is above the burn', () => {
    const f = run('maintenance', { floorKcal: 3200 });
    expect(dayOutlook(f, 2)).toMatchObject({ goalIntake: 3200, room: 3200, deficit: -150, guardGap: 150 });
  });
  it('has no average before the week starts', () => {
    expect(run('maintenance', { now: new Date('2026-12-10T08:00:00Z') }).balance).toMatchObject({ average: null, days: 0 });
  });
  it('is on target within 100 kcal as shown', () => {
    expect([104, -104, 105, -106].map(onTargetBalance)).toEqual([true, true, false, false]);
  });
});
it('gives a fat-loss week no balance, and each day the week’s goal intake', () => {
  const f = computeWeekForecast(week({ exercise: { '2026-12-14': [[600, 1]] } }));
  expect(f.balance).toBeNull();
  expect(new Set(f.days.map((d) => d.goalIntake))).toEqual(new Set([f.goalIntake]));
});
```

- [ ] **Step 2: Run them and see them fail**. Run: `pnpm vitest run src/domain/forecast.test.ts`. Expected: FAIL, `balance` is undefined.
- [ ] **Step 3: Implement** the rules above. The fat-loss sums stay as they are.
- [ ] **Step 4: Run** `pnpm vitest run src/domain src/components/forecast-strip.test.ts`. Expected: PASS, with no fat-loss expectation edited.
- [ ] **Step 5: Commit** `feat(week): maintenance and gain keep a balance instead of a deficit`

---

### Task 3: Server: weeks, macros per day and saving

**Files:**
- Modify: `src/server/week.ts`, `src/server/goals.ts`, `src/server/suggest.ts`, `src/server/eat-out/day.ts`, `src/domain/macros.ts`, `src/domain/eating-out.ts`, `src/server/test-helpers.ts`, `src/app/(app)/eat-out/page.tsx`, `src/app/(app)/goal/actions.ts`, `src/app/(app)/settings/page.tsx`, `src/app/(app)/week/page.tsx`, `src/app/(app)/today/page.tsx`, `src/app/(app)/progress/page.tsx`, `src/components/eat-out/dish-card.tsx` and its callers
- Test: `src/server/week.test.ts`, `src/server/goals.test.ts`, `src/server/suggest.test.ts`, `src/domain/macros.test.ts`, `src/domain/eating-out.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  ```ts
  // WeekResult gains; `macros` stays the target without workouts
  macroTargets: Macros[]; // Monday first
  // macros.ts
  export function weekMacroSummary(days: DayMacros[], targets: Macros[]): WeekMacroSummary; // row target: the counted days' average, or targets[0] with none
  // goals.ts
  export type GoalChoice = { kind: GoalKind; choice: 'recommended' | 'own'; targetWeightKg: number; targetDay: Day | null };
  // eating-out.ts: EatOutDay gains `kind: GoalKind`
  export function effectText(effect: DishEffect, unit: EnergyUnit, kind: GoalKind): string;
  // eat-out/day.ts
  loadEatOutDay(db, userId, { kind, dailyTargetKcal, minimumKcal }, now)
  // test-helpers.ts
  export async function setGoal(db: Db, userId: string, over: Partial<typeof goal.$inferInsert>): Promise<void>; // fat loss, fixed 1, 2000-01-01 unless overridden
  ```

What changes:
- `build` passes `goal.kind` and `weeklyTargetDeficit(lossKgPerWeek(goal, weightKg), 0)`. For maintenance and gain, `carryNote` is null and `carryInKcal` and `undoneCarryKcal` are 0.
- `macroTargets[i]` is `macros`, with carbs raised by `round((days[i].goalIntake - dailyTarget.intake) / 4)` for maintenance and gain. This holds for typed carbs too.
- Today, Week and `suggest.ts` use the shown day's `macroTargets`. Eating out and the Week tab's day panels use `days[i].goalIntake`. Settings passes `week.goal.kind` to `defaultMacros`.
- Progress asks `carryInto` only when `week.goal.kind` is `fat_loss`.
- `saveGoal` picks the planner by kind. Maintenance ignores `choice` and the date, and stores `paceKind: 'fixed'`, `paceValue: 0`, `targetDay: null`.
- The effort a save carries on from is the current version if its kind matches; else, when the current version was saved today, the version before it if that one matches; else none.

- [ ] **Step 1: Write the failing tests**

```ts
// week.test.ts, using the worked example's profile (male, 1991-06-15, 180 cm, 80 kg; burn 2,106, minimum 1,755) on 2026-12-27
it('judges a maintenance week by the burn, with workouts added to that day’s carbs', async () => {
  await setGoal(db, userId, { kind: 'maintenance', paceValue: 0, targetWeightKg: 80 });
  // a 300 kcal, 60 minute workout on Sunday 27 December: 212.25 net
  const w = await loadWeekForecast(db, userId, '2026-12-21', now);
  expect(w).toMatchObject({ macros: { proteinG: 128, fatG: 64, carbsG: 255 }, forecast: { kind: 'maintenance', targetDeficit: 0 } });
  expect(w.macroTargets[6]).toEqual({ proteinG: 128, fatG: 64, carbsG: 308 });
  expect(w.macroTargets[0].carbsG).toBe(255);
});
it('ignores a stored carry unless the goal is fat loss, and keeps it for a change back', ...);
// plan_week row: carryInKcal 500, carryNote 'x'. Maintenance: carryInKcal 0, undoneCarryKcal 0, carryNote null, targetDeficit 0.
// Then the day's version replaced by fat loss at 1 kg: carryInKcal 500, targetDeficit 8,200.
it('keeps a closed week’s fat-loss result after a change to gain', ...);
// fat loss from 2000-01-01, gain from 2026-12-27: the week of 2026-12-14 has kind 'fat_loss' and the same forecast as before the change.

// goals.test.ts (the save helper gains a kind argument, 'fat_loss' first)
it('saves maintenance with no date and no pace', ...);
// { kind: 'maintenance', targetWeightKg: 80, targetDay: null, paceKind: 'fixed', paceValue: 0, originDay: '2026-12-27', originWeightKg: 80 }
it('saves a gain, recommended and by date', ...);
// to 82: percent 0.25, targetDay '2027-03-07'; by 2027-02-21: fixed 0.25
it('starts a new effort for a different kind', ...);
// fat loss on 2026-12-27 at 80; on 2027-01-20 at 78 a gain to 80: originDay '2027-01-20', originWeightKg 78
it('keeps the start when the kind is changed and changed back on one day', ...);
// fat loss on 2026-12-27 at 80; on 2027-01-20 at 78 maintenance at 78, then fat loss to 72: originDay '2026-12-27', originWeightKg 80
it('refuses a weight to hold more than 3 kg away', ...); // field targetWeightKg

// suggest.test.ts
it('leaves room and carbs for a workout on a maintenance day', ...); // kcalCeiling up by the net burn, carbsG by a quarter of it

// macros.test.ts: existing calls pass days.map(() => target)
it('judges each day by its own target and shows the average target', ...); // carbs targets 200 and 300, eaten 200 and 300: target 250, onTargetDays 2

// eating-out.test.ts: existing calls gain 'fat_loss'
expect(effectText(dishEffect(400, 520, 0), 'kcal', 'maintenance')).toBe('120 over today’s target');
expect(effectText(dishEffect(-70, 500, 0), 'kcal', 'muscle_gain')).toBe('Another 500 over today’s target');
expect(effectText(dishEffect(400, 300, 0), 'kcal', 'maintenance')).toBe('100 left today after this');
```

Tests shown with `...` take their figures from the comment beside them, in the style of their file.

- [ ] **Step 2: Run them and see them fail**. Run: `pnpm vitest run src/server/week.test.ts src/server/goals.test.ts src/server/suggest.test.ts src/domain/macros.test.ts src/domain/eating-out.test.ts --maxWorkers=4`. Expected: FAIL on the new cases only.
- [ ] **Step 3: Implement.** The Goal form passes `kind: 'fat_loss'` until Task 5.
- [ ] **Step 4: Run** `pnpm test --maxWorkers=4` and `pnpm tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(goal): save and load maintenance and muscle gain`

---

### Task 4: Wording on Today, Week and Progress

**Files:**
- Create: `src/components/balance-text.ts`
- Modify: `src/components/forecast-strip-lines.ts`, `src/components/forecast-strip.tsx`, `src/app/(app)/today/page.tsx`
- Test: `src/components/balance-text.test.ts` (new), `src/components/forecast-strip.test.ts`

**Interfaces:**
- The exported functions of `forecast-strip-lines.ts` keep their names and arguments, except `pastDayHeadline(result, f, unit)`, which needs the week for its kind. Each hands over to `balance-text.ts` when `kind` is not `fat_loss`.
- `DayCell` renames `over` to `warn` (coral) and gains `label` for screen readers, replacing `cellLabel`.
- New: `pastDayTarget(f: WeekForecast): { label: string; kcal: number } | null`. Fat loss `Target deficit`; gain `Target surplus`; maintenance null, since the Burnt figure beside it is the target.
- `ForecastStrip` renders the first line as the target and every other line it is given, so a week without "So far" or "To finish" works. "So far" keeps its muted part on the same line; other lines put it beneath.

Exact wording (kcal; kJ converts the figure and the unit name):

| Function | Maintenance | Muscle gain |
|---|---|---|
| Week target line | `Target: match your burn` | `Target surplus 1,540 kcal` |
| So far (absent before the week starts and once it is done) | `50 a day over your burn`, `50 a day under your burn`, `matching your burn` | same |
| Projected | same three forms, for the whole week | same |
| Final, also `pastWeekText` after "Final " | `60 a day over your burn` | `1,400 of 1,540 surplus`; under the burn `300 under your burn, against 1,540 surplus` |
| Days counted by the missed-day rule | `(2 days counted at your burn)` | same |
| Status pill | `On target`, `1,440 over this week`, `1,440 under this week` | `On target`, `1,000 over target`, `1,570 under target` |
| Today, headline | `At your burn today`, `300 kcal over your burn today` | `220 kcal surplus today` |
| Today, detail | `Target: match your burn · on target`, `... · 300 over` | `Target 220 · on target`, `Target 220 · 400 over` |
| Today, room | `400 kcal left to reach your burn`, `You have reached your burn` | `400 kcal left to reach your target`, `You have reached your target` |
| Today, minimum above the goal | `Your minimum of 3,200 kcal is above this goal, so today aims for your minimum.` | same |
| Past day, headline | `40 kcal under your burn`, `120 kcal over your burn`, `Matched your burn` | `220 kcal surplus`, `40 kcal under your burn`, `No surplus` |
| Day strip value, label | `-40` "40 under your burn", `+120` "120 over your burn", `0` "matched your burn" | same |
| Past day note, missed | `No food logged, so this day counts at your burn.` | same |
| Past day note, rated Normal | `You rated this day Normal, so it counts at your burn.` | same |
| Day notes | `1 day has less than your minimum logged and counts at your burn.`, `2 days have less than your minimum logged and count at your burn.` | same |

The pill's figure is the total so far away from target, `(average - target) x days`. Its tone, the coral day cell and Today's tone all use `onTargetBalance` against the goal's target. `light` is always null for these goals. A light day rated As logged always names the minimum.

- [ ] **Step 1: Write the failing tests.** One `it.each` per row of the table in `balance-text.test.ts`, built with `computeWeekForecast` on the same 3,050 burn as Task 2, plus one kJ case per function (surplus 220 reads `920 kJ surplus today`, 1,540 reads `6,440 kJ`). The week cases:

```ts
// maintenance, Wed 12:00: Mon 3,150 and Tue 3,110 -> So far '50 a day over your burn', Projected '20 a day over your burn', pill 'On target'
// maintenance, Wed 12:00: Mon and Tue 3,770 -> pill '1,440 over this week', tone 'behind'
// gain, Wed 12:00: Mon and Tue 3,770 -> pill '1,000 over target'
// gain, Wed 12:00: Mon 1,700 rated As logged, Tue 3,270 -> pill '1,570 under target'
// finished maintenance week, 3,110 every day -> 'Final 60 a day over your burn'
// finished gain week, six days 3,270 and one 3,130 -> 'Final 1,400 of 1,540 surplus'
// next week, nothing planned -> lines are the target only, Projected 'matching your burn'
it('never says deficit, short or pace for these goals', () => {
  // joins every string the functions give for both kinds and expects not to match /deficit|short|pace|carr/i
});
```

- [ ] **Step 2: Run them and see them fail**. Run: `pnpm vitest run src/components/balance-text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, then use `pastDayTarget`, the new headline argument and the guard line on Today.
- [ ] **Step 4: Run** `pnpm vitest run src/components --maxWorkers=4`, `pnpm tsc --noEmit` and `pnpm lint`. Expected: PASS, with fat-loss wording untouched.
- [ ] **Step 5: Commit** `feat(today): wording for maintenance and muscle gain`

---

### Task 5: Goal screen, goal card and sources

**Files:**
- Modify: `src/components/goal-text.ts`, `src/components/goal-card.tsx`, `src/app/(app)/goal/goal-form.tsx`, `src/app/(app)/goal/actions.ts`, `src/app/(app)/goal/sources.ts`, `e2e/profile.ts`
- Test: `src/components/goal-text.test.ts`, `e2e/goal.spec.ts`

**Interfaces:**
- `saveGoalAction` input gains `kind`. `OptionText` gains `surplus: string | null`; when it is set, `PlanCard` shows Eat and Surplus and no deficit or exercise rows. `GoalCardText` gains `title`. `startingFiguresNote(kind, hasOwnDate)`. `goalSources(kind)` replaces `GOAL_SOURCES`.
- New `holdText(hold, unit): { burn: string; eat: string; macros: string }`.

The screen:
- "I want to" is a radio group of `Lose fat`, `Maintain` and `Build muscle`, styled like the kcal and kJ switch in Settings, starting on the current goal's kind or `Lose fat`. What was typed for one kind is still there on switching back.
- The weight box reads `Target weight (kg)`, or `Weight to hold (kg)` for Maintain, which starts at the weight now and has no date box.
- Maintain shows one card headed `Maintain`, `Hold 80 kg`, with Burn, Eat and macros, and the button `Use this goal`. Below it: `Workouts add to what you can eat that day.`
- Build muscle shows the two cards with Surplus, then `The surplus only builds muscle alongside strength training.` and the workouts line.

Wording:

| Where | Maintenance | Muscle gain |
|---|---|---|
| `goalSummary` | `Maintenance, holding 80 kg.` | `Muscle gain to 82 kg by 7 Mar 2027, 0.25% of your weight a week.` |
| Card title | `Maintenance` | `Muscle gain` |
| Card headline | `Holding 80 kg` | `81 kg, 50% there` |
| Card detail | `Now 80.4 kg.` | `On course for 7 Mar 2027. Target 7 Mar 2027.` |
| `startingFiguresNote` | not shown | `These are the figures to start with. They go up a little as your weight does.`, or with an own date `These are the figures to start with. The recommended ones go up a little as your weight does. Your date keeps the same surplus to the end.` |

Reached, for loss and gain: `You have reached 72 kg. Change your goal to Maintain to hold it.` One weigh-in there for a gain: `One more weigh-in at 82 kg or over and you are there.` Weight under a gain's origin shows 0%.

Sources: the two burn rows and the fat row show for every kind. Fat loss keeps its three. Maintenance adds `Protein: 1.6 g per kg` (Morton 2018). Gain adds `Pace: 0.25% of your weight a week` (Iraki 2019, Helms 2023: a small trial where faster gain mostly added fat) and `Protein: 1.8 g per kg` (Iraki 2019: the middle of its 1.6 to 2.2 g range). Links are in the design.

- [ ] **Step 1: Write the failing unit tests** in `goal-text.test.ts`: one case per cell above, both reached lines, the 0% case, and:

```ts
expect(optionText(planMuscleGain(ctx, { targetWeightKg: 82, targetDay: null }).recommended!, 'kcal')).toMatchObject({
  pace: '0.25% a week, 0.2 kg at first', by: 'There by 7 Mar 2027', surplus: '220 kcal a day',
  eat: '2,330 kcal a day', macros: 'Protein 144 g, fat 64 g, carbs 294 g', warning: null,
});
expect(holdText(planMaintenance(ctx, 80).hold!, 'kcal')).toEqual({
  burn: '2,110 kcal a day', eat: '2,110 kcal a day', macros: 'Protein 128 g, fat 64 g, carbs 255 g',
});
```

- [ ] **Step 2: Run them and see them fail**, implement the wording, and see them pass. Run: `pnpm vitest run src/components/goal-text.test.ts`.
- [ ] **Step 3: Write the failing e2e tests** in `goal.spec.ts`, before the last test so the run still ends on a fat-loss goal. `setProfile` picks `Lose fat` before filling its boxes.
  - `maintains`: choose Maintain; the weight box holds 80 and there is no date box; use it; Progress shows `Holding 80 kg`; Today shows `Target: match your burn`; the week card shows no `To finish`; Settings reads `Maintenance, holding 80 kg.`
  - `builds muscle`: choose Build muscle; 80 shows the "above your weight" message; 82 shows `0.25% a week` and `Surplus`; use recommended; Today shows `Target 220`.
  - `keeps what was typed when switching kinds`: 72 in Lose fat, switch to Build muscle and back, still 72.
  - `nothing scrolls sideways at 360 px`: repeat the check with each kind chosen.
- [ ] **Step 4: Run them and see them fail**, build the screen, and see them pass. Run: `pnpm e2e e2e/goal.spec.ts e2e/settings.spec.ts e2e/profile-gate.spec.ts`. Expected: PASS.
- [ ] **Step 5: Look at it.** Screenshots at 360 px of the Goal screen in all three kinds, and Today and Progress with maintenance and with gain. Check wrapping, contrast and tap targets. Remove the temporary script.
- [ ] **Step 6: Commit** `feat(goal): choose Maintain or Build muscle`

---

### Task 6: Full check

- [ ] **Step 1:** Run in turn: `pnpm test --maxWorkers=4`, `pnpm e2e`, `pnpm e2e:pwa`, `pnpm tsc --noEmit`, `pnpm lint`. Expected: all pass.
- [ ] **Step 2:** Search for wording that only fits a deficit: `grep -rniE "deficit|shortfall" src --include=*.tsx`. Every hit is either fat-loss only or a comment.
