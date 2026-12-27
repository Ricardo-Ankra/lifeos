# Goal planner, step 1: fat loss Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "Weekly fat-loss goal" number with a saved fat-loss goal (target weight, recommended pace or own date), and use InBody readings to estimate the burn.

**Architecture:** Goals are dated versions in a `goal` table; each week looks up the version in force at its Sunday, so closed weeks never move. Pure functions in `src/domain` do all the sums and limits, so the Goal screen can redraw while typing and the server can repeat the same checks on save. `loadBody` becomes the one place weight, body fat, burn and minimum are worked out for a week.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-lifeos-goal-planner-design.md`. This plan covers build step 1 only.

## Global Constraints

- Work on branch `goal-planner`. Paths are relative to `apps/web`. Run commands from `apps/web`.
- Fat loss only. The database enum holds all three kinds, but the server refuses the other two and no screen mentions them.
- `burn adjustment` and `suggestions hidden until` belong to step 3. No column is added for them now.
- 7,700 kcal per kg. Recommended pace 0.7% of body weight a week, capped at 1 kg. Own date from 0.25 to 1 kg a week. Lowest target is a BMI of 18.5. Target at least 0.5 kg below the weight now.
- Resting burn with body fat readings: `370 + 21.6 x lean kg`, body fat averaged over the 56 days ending on the week's Sunday. Without: Mifflin-St Jeor. Baseline is resting burn x 1.2.
- Protein 2.0 g and fat 0.8 g per kg, carbs the rest (`defaultMacros`, unchanged). Macros typed in Settings win.
- `profile.goal_kg_per_week` stays in the database, unread after this step.
- Days roll over at 04:00: "today" is always `logDayFor(now)`.
- Energy shows in the owner's unit through `formatEnergy`, rounded to 10. Typed figures go through `typedNumber`, so a decimal comma works.
- Copy: South African English, no em or en dashes, plain words. Tap targets at least 44 px (`min-h-11`).
- The migration is 0010.
- Never put `DATABASE_URL` in `.env.local`. The repo is public: no personal figures in tests beyond the worked example.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push.

## Review Focus

1. A Goal screen left open overnight: the date typed yesterday may now need more than 1 kg a week. Saving shows the date message and saves nothing. (Task 4)
2. Changing the goal twice in one day: one version, with the origin of the effort kept. (Task 4)
3. Saving a day's weight again without the InBody figures: the readings stay. (Task 3)
4. Weight above where the goal began: progress shows 0%, never a negative. (Task 7)
5. A target typed as "72,5": read as 72.5, in the live cards and on save. (Task 6)

## Files

| File | Job |
|---|---|
| `drizzle/0010_goal.sql`, `src/db/schema.ts` | `goal` table, two `weigh_in` columns, backfill |
| `src/domain/goal.ts` | kinds, version lookup, pace, finish day |
| `src/domain/goal-plan.ts` | limits and the two plan cards' figures |
| `src/domain/energy.ts`, `src/domain/targets.ts` | burn from lean mass, average body fat, carry limit |
| `src/server/body.ts` | weight, burn and minimum for a week |
| `src/server/goals.ts` | read and save goal versions |
| `src/components/goal-text.ts` | all goal wording |
| `src/app/(app)/goal/` | the Goal screen |
| `src/components/goal-card.tsx` | the Progress card |

---

### Task 1: Table, columns and backfill

**Files:**
- Modify: `src/db/schema.ts`
- Create: `src/domain/goal.ts` (constants and type only), `drizzle/0010_goal.sql` and its snapshot
- Test: `src/db/schema.test.ts`

**Interfaces:**
- Produces, in `src/domain/goal.ts` (import only `./dates` by relative path, since the schema imports this file):
  ```ts
  export const GOAL_KINDS = ['fat_loss', 'maintenance', 'muscle_gain'] as const;
  export type GoalKind = (typeof GOAL_KINDS)[number];
  export const PACE_KINDS = ['percent', 'fixed'] as const;
  export type PaceKind = (typeof PACE_KINDS)[number];
  export type GoalVersion = {
    kind: GoalKind; startDay: Day;
    originDay: Day | null; originWeightKg: number | null;
    targetWeightKg: number | null; targetDay: Day | null;
    paceKind: PaceKind; paceValue: number; // percent of body weight a week, or kg a week
  };
  ```
- Produces, in the schema: `goal` (`user_id` cascade, `kind` enum `goal_kind`, `start_day`, `origin_day`, `origin_weight_kg`, `target_weight_kg`, `target_day`, `pace_kind` enum `goal_pace_kind`, `pace_value`, `created_at`; primary key `user_id, start_day`), and nullable `weighIn.bodyFatPct` (`body_fat_pct`) and `weighIn.muscleKg` (`muscle_kg`).

- [ ] **Step 1: Write the failing tests in `schema.test.ts`**

```ts
it('allows one goal version per owner per day', async () => {
  const { db, userId } = await setup();
  const row = { userId, kind: 'fat_loss' as const, startDay: '2026-12-27', paceKind: 'fixed' as const, paceValue: 1 };
  await db.insert(goal).values(row);
  await expect(db.insert(goal).values(row)).rejects.toThrow();
});

it('migration 0010 turns the old weekly figure into a goal, for complete profiles only', async () => {
  const { db, userId } = await setup();
  const otherId = await addOtherUser(db);
  await db.insert(profile).values({ userId, sex: 'male', birthDate: '1990-12-15', heightCm: 180, goalKgPerWeek: 0.8 });
  await db.insert(profile).values({ userId: otherId }); // opened the app once, never filled it in
  const sqlText = readFileSync(join(migrationsFolder, '0010_goal.sql'), 'utf8');
  const backfill = sqlText.split('--> statement-breakpoint').find((s) => s.includes('INSERT INTO "goal"'));
  await db.execute(sql.raw(backfill!));
  const rows = await db.select().from(goal);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    userId, kind: 'fat_loss', startDay: '2000-01-01', paceKind: 'fixed', paceValue: 0.8,
    originDay: null, originWeightKg: null, targetWeightKg: null, targetDay: null,
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/db/schema.test.ts`
Expected: FAIL, `goal` is not exported.

- [ ] **Step 3: Add the constants, the schema and the migration**

Run `pnpm db:generate --name goal`, then append to `drizzle/0010_goal.sql` after a `--> statement-breakpoint`:

```sql
INSERT INTO "goal" ("user_id", "kind", "start_day", "pace_kind", "pace_value")
SELECT "user_id", 'fat_loss', '2000-01-01', 'fixed', "goal_kg_per_week" FROM "profile"
WHERE "sex" IS NOT NULL AND "birth_date" IS NOT NULL AND "height_cm" IS NOT NULL;
```

The early start day keeps the backfilled goal from being replaced by one set on release day, which would re-judge past weeks.

- [ ] **Step 4: Run them and see them pass**

Run: `pnpm vitest run src/db/schema.test.ts && pnpm exec tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit** `feat(goal): goal versions and InBody columns, with the old weekly figure carried over`

---

### Task 2: Goal sums and limits

**Files:**
- Modify: `src/domain/goal.ts`, `src/domain/dates.ts`
- Create: `src/domain/goal-plan.ts`
- Test: `src/domain/goal.test.ts`, `src/domain/goal-plan.test.ts`, `src/domain/dates.test.ts`

**Interfaces:**
- Consumes: `GoalVersion` (Task 1); `defaultMacros` from `targets.ts`.
- Produces, in `dates.ts`: `formatDate(day: Day): string` giving "21 Feb 2027"; `daysBetween(from: Day, to: Day): number`.
- Produces, in `goal.ts`:
  ```ts
  export const RECOMMENDED_LOSS_PERCENT = 0.7;
  export const MAX_LOSS_KG = 1;
  export const MIN_LOSS_KG = 0.25;
  export function paceKgPerWeek(g: Pick<GoalVersion, 'paceKind' | 'paceValue'>, weightKg: number): number;
  export function goalInForce(versions: GoalVersion[], weekStart: Day): GoalVersion | null;
  /** The day the target is reached from `weightKg` on `today`; `today` when already there. */
  export function finishDay(g: Pick<GoalVersion, 'paceKind' | 'paceValue'>, weightKg: number, targetKg: number, today: Day): Day;
  ```
- Produces, in `goal-plan.ts`:
  ```ts
  export type TypedMacros = { proteinG: number | null; fatG: number | null; carbsG: number | null };
  export type GoalContext = {
    today: Day; weightKg: number; heightCm: number;
    baselineKcal: number; minimumKcal: number; typed: TypedMacros;
  };
  export type PlanOption = {
    paceKind: PaceKind; paceValue: number; paceKg: number; finishDay: Day;
    deficitKcal: number; fromFoodKcal: number; fromExerciseKcal: number; // a day
    eatKcal: number; atMinimum: boolean;
    macros: { proteinG: number; fatG: number; carbsG: number };
    warning: 'over-1-percent' | 'over-500' | null;
  };
  export type FatLossPlan = {
    targetError: string | null;
    dateError: { text: string; offer: Day | null } | null;
    recommended: PlanOption | null; own: PlanOption | null;
  };
  /** Null means the box is empty: no error, and no card that needs it. NaN means typed but not a number. */
  export function planFatLoss(ctx: GoalContext, input: { targetWeightKg: number | null; targetDay: Day | null }): FatLossPlan;
  ```

- [ ] **Step 1: Write the failing tests**

`goal.test.ts`:

```ts
const percent = { paceKind: 'percent', paceValue: 0.7 } as const;
const fixed = (paceValue: number) => ({ paceKind: 'fixed', paceValue }) as const;

it('works out kg a week, capping the percentage at 1 kg', () => {
  expect(paceKgPerWeek(percent, 80)).toBeCloseTo(0.56, 10);
  expect(paceKgPerWeek(percent, 150)).toBe(1);
  expect(paceKgPerWeek(fixed(0.5), 80)).toBe(0.5);
});

it('finds the finish day', () => {
  expect(finishDay(percent, 80, 72, '2026-12-27')).toBe('2027-04-11'); // 105 days
  expect(finishDay(fixed(1), 80, 72, '2026-12-27')).toBe('2027-02-21');
  expect(finishDay(percent, 150, 140, '2026-12-27')).toBe('2027-03-08'); // 1 kg a week to 142.9, then 0.7%
  expect(finishDay(fixed(1), 72, 72, '2026-12-27')).toBe('2026-12-27');
});

describe('goalInForce', () => {
  const v = (startDay: Day) => ({ ...base, startDay });
  const versions = [v('2026-12-23'), v('2000-01-01'), v('2026-12-28')];
  it('uses the latest version started by the week’s Sunday', () => {
    expect(goalInForce(versions, '2026-12-14')?.startDay).toBe('2000-01-01');
    expect(goalInForce(versions, '2026-12-21')?.startDay).toBe('2026-12-23'); // changed mid-week: the whole week
    expect(goalInForce(versions, '2026-12-28')?.startDay).toBe('2026-12-28');
  });
  it('uses the first version for earlier weeks, and null with none', () => {
    expect(goalInForce([v('2026-12-23')], '2026-11-30')?.startDay).toBe('2026-12-23');
    expect(goalInForce([], '2026-12-21')).toBeNull();
  });
});
```

`goal-plan.test.ts`, with the spec's worked example:

```ts
const ctx: GoalContext = {
  today: '2026-12-27', weightKg: 80, heightCm: 180, baselineKcal: 2106, minimumKcal: 1755,
  typed: { proteinG: null, fatG: null, carbsG: null },
};
const plan = (targetWeightKg: number | null, targetDay: Day | null, o: Partial<GoalContext> = {}) =>
  planFatLoss({ ...ctx, ...o }, { targetWeightKg, targetDay });

it('gives both plans for 80 to 72 kg in 8 weeks', () => {
  const { recommended, own, targetError, dateError } = plan(72, '2027-02-21');
  expect([targetError, dateError]).toEqual([null, null]);
  expect(recommended).toMatchObject({ finishDay: '2027-04-11', atMinimum: true, warning: 'over-500' });
  expect(recommended!.deficitKcal).toBeCloseTo(616, 6);
  expect(recommended!.fromFoodKcal).toBeCloseTo(351, 6);
  expect(recommended!.fromExerciseKcal).toBeCloseTo(265, 6);
  expect(own).toMatchObject({ paceKind: 'fixed', finishDay: '2027-02-21', atMinimum: true, warning: 'over-1-percent' });
  expect(own!.paceValue).toBeCloseTo(1, 10);
  expect(own!.fromExerciseKcal).toBeCloseTo(749, 6);
  for (const o of [recommended!, own!]) {
    expect(o.eatKcal).toBe(1755);
    expect(o.macros).toEqual({ proteinG: 160, fatG: 64, carbsG: 135 });
  }
});

it('needs no exercise when food alone covers the deficit', () => {
  const { own } = plan(76, '2027-04-18'); // 4 kg in 16 weeks: 0.25 kg, 275 kcal a day
  expect(own).toMatchObject({ atMinimum: false, warning: null });
  expect(own!.eatKcal).toBeCloseTo(1831, 6);
  expect(own!.fromExerciseKcal).toBeCloseTo(0, 6);
});

it('counts a minimum above the burn as exercise to make up', () => {
  const { recommended } = plan(72, null, { minimumKcal: 2206 });
  expect(recommended).toMatchObject({ eatKcal: 2206, fromFoodKcal: 0 });
  expect(recommended!.fromExerciseKcal).toBeCloseTo(716, 6);
});

it('keeps typed macros', () => {
  expect(plan(72, null, { typed: { proteinG: 180, fatG: null, carbsG: null } }).recommended!.macros.proteinG).toBe(180);
});

it('limits the target weight', () => {
  expect(plan(79.6, null).targetError).toBe('Choose a target at least 0.5 kg below your weight now (80 kg).');
  expect(plan(79.5, null).targetError).toBeNull();
  expect(plan(59.9, null).targetError).toBe('The lowest healthy target for your height is 60 kg.');
  expect(plan(60, null).targetError).toBeNull();
  expect(plan(Number.NaN, null).targetError).toBe('Enter a target weight in kg.');
  expect(plan(59.9, '2027-02-21')).toMatchObject({ recommended: null, own: null });
});

it('limits the date and offers the nearest one allowed', () => {
  expect(plan(72, '2027-02-20')).toMatchObject({
    own: null,
    dateError: { text: 'That needs more than 1 kg a week. The earliest date is 21 Feb 2027.', offer: '2027-02-21' },
  });
  expect(plan(72, '2027-08-09').dateError).toEqual({
    text: 'That is slower than 0.25 kg a week. The latest date is 8 Aug 2027.', offer: '2027-08-08',
  });
  expect(plan(72, '2027-08-08').dateError).toBeNull();
  expect(plan(72, '2026-12-27').dateError?.offer).toBe('2027-02-21');
  expect(plan(72, '2027-02-20').recommended).not.toBeNull();
});

it('shows nothing and no error while the boxes are empty', () => {
  expect(plan(null, null)).toEqual({ targetError: null, dateError: null, recommended: null, own: null });
  expect(plan(72, null)).toMatchObject({ dateError: null, own: null });
});
```

`dates.test.ts`: `formatDate('2027-02-21')` is `'21 Feb 2027'`; `daysBetween('2026-12-27', '2027-02-21')` is 56.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/domain/goal.test.ts src/domain/goal-plan.test.ts src/domain/dates.test.ts`
Expected: FAIL, functions not defined.

- [ ] **Step 3: Implement**

Percent finish: weeks at 1 kg until the weight where 0.7% is 1 kg, then `ln(target / weight) / ln(1 - percent / 100)`. Days are weeks x 7, rounded up after dropping floating-point dust (round to 6 decimals first). The earliest allowed date rounds days up, the latest rounds down, with the same dust rule. `deficitKcal` is pace kg x 1,100; `eatKcal` is `max(baseline - deficit, minimum)`; `fromExerciseKcal` is `deficit - (baseline - eat)`; `fromFoodKcal` is `max(0, baseline - eat)`. Warning: over 1% of the weight now a week first, else over 500 a day.

- [ ] **Step 4: Run them and see them pass**

Same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat(goal): work out the recommended pace, an own date and their limits`

---

### Task 3: InBody readings and the burn from lean mass

**Files:**
- Modify: `src/domain/energy.ts`, `src/domain/targets.ts`, `src/server/weigh-ins.ts`, `src/server/week.ts`, `src/server/profile.ts`, `src/app/(app)/progress/actions.ts`, `src/app/(app)/progress/page.tsx`, `src/components/entry-forms.tsx`
- Create: `src/server/body.ts`, `src/components/weigh-in-text.ts`
- Test: `src/domain/energy.test.ts`, `src/domain/targets.test.ts`, `src/server/weigh-ins.test.ts`, `src/server/week.test.ts`, `src/server/profile.test.ts`, `src/components/weigh-in-text.test.ts`, `e2e/progress.spec.ts`

**Interfaces:**
- Consumes: `weighIn.bodyFatPct`, `weighIn.muscleKg` (Task 1).
- Produces:
  ```ts
  // energy.ts: lean-mass formula when bodyFatPct is a number, else bmr()
  export function restingBurn(p: { sex: Sex; weightKg: number; heightCm: number; age: number; bodyFatPct: number | null }): number;
  // targets.ts
  export type WeighIn = { day: Day; weightKg: number; bodyFatPct?: number | null; muscleKg?: number | null };
  export function averageBodyFat(weighIns: WeighIn[], upTo: Day): number | null; // the 56 days ending on upTo
  export function leanKg(w: { weightKg: number; bodyFatPct: number }): number;
  // weigh-ins.ts: undefined keeps what is stored
  export async function upsertWeighIn(db, userId, day, weightKg, now?, readings?: { bodyFatPct?: number; muscleKg?: number }): Promise<void>;
  // body.ts
  export type Missing = 'sex' | 'birthDate' | 'heightCm' | 'weight' | 'goal';
  export type Body = {
    status: 'ok'; profile: ProfileRow; weightKg: number; weighedOn: Day | null; heightCm: number;
    bmrKcal: number; baselineKcal: number; floorKcal: number;
  };
  export async function loadBody(db: Db, userId: string, weekStart: Day): Promise<Body | { status: 'incomplete'; missing: Missing[] }>;
  // weigh-in-text.ts
  export function weighInText(w: WeighIn): string; // "78.6 kg, 18.9% fat, 35.6 kg muscle"
  ```
  `listWeighIns` returns the two readings too. `loadBody` takes over the weight, missing-field, BMR, baseline and floor code now in `week.ts` `build`, unchanged apart from `restingBurn`; `build` calls it.

- [ ] **Step 1: Write the failing domain tests**

```ts
// energy.test.ts
it.each([[16, 1821.52], [20, 1752.4], [24, 1683.28]])('uses lean mass at %i%% body fat', (bodyFatPct, kcal) => {
  expect(restingBurn({ sex: 'male', weightKg: 80, heightCm: 180, age: 35, bodyFatPct })).toBeCloseTo(kcal, 6);
});
it('uses Mifflin-St Jeor with no reading', () => {
  expect(restingBurn({ sex: 'male', weightKg: 80, heightCm: 180, age: 35, bodyFatPct: null })).toBe(1755);
});

// targets.test.ts
it('averages body fat over the 56 days ending on the day asked', () => {
  const w = (day: Day, bodyFatPct: number | null) => ({ day, weightKg: 80, bodyFatPct });
  const all = [w('2026-10-25', 30), w('2026-10-26', 20), w('2026-12-01', null), w('2026-12-20', 18), w('2026-12-21', 5)];
  expect(averageBodyFat(all, '2026-12-20')).toBe(19); // 25 Oct is day 57, 21 Dec is later
  expect(averageBodyFat([w('2026-12-20', null)], '2026-12-20')).toBeNull();
});
```

- [ ] **Step 2: Write the failing server and wording tests**

- `weigh-ins.test.ts`: saves 18.9 and 35.6 and lists them; saving the day again with only a weight of 78.4 keeps both; 2.9 and 60.1 are refused under `bodyFatPct` with "Body fat must be from 3 to 60%."; 9 and 71 under `muscleKg` with "Muscle must be from 10 to 70 kg."; at 80 kg and 20%, muscle 64 is refused under `muscleKg` with "Muscle must be less than your lean mass (64 kg)." and 63.9 is accepted; muscle sent alone is checked against the stored body fat.
- `week.test.ts`: with the 95 kg start weight, a weigh-in of 90 kg at 10% on 2026-12-14 gives `bmrKcal` 2119.6 for the week of 2026-12-14 and still 1905 for the week of 2026-12-07.
- `profile.test.ts`: after a weigh-in of 90 kg at 10%, an owner floor of 1,900 is refused with a message containing "2,120", the same minimum the week uses.
- `weigh-in-text.test.ts`: all three figures; weight only gives "78.6 kg"; fat without muscle and muscle without fat.

- [ ] **Step 3: Run them and see them fail**

Run: `pnpm vitest run src/domain src/server/weigh-ins.test.ts src/server/week.test.ts src/server/profile.test.ts src/components/weigh-in-text.test.ts`
Expected: FAIL on the new tests only.

- [ ] **Step 4: Implement**

`upsertWeighIn` reads the day's row, merges, then checks the merged figures. `saveProfile` averages body fat up to this week's Sunday, as `loadBody` does. In the form, below weight and day: the line "From an InBody scan (optional)", then `bodyFatPct` "Body fat (%)" and `muscleKg` "Skeletal muscle (kg)" side by side, then "Scan at the same time of day, before training and eating." Blank boxes go through `optional`. The weigh-ins list uses `weighInText`.

- [ ] **Step 5: Run them and see them pass, then the whole unit suite**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 6: Add the e2e test, at the end of `progress.spec.ts`**

"an InBody reading is saved with a weigh-in": add today's weigh-in of 90 kg, 20 and 40; the first row contains "90 kg, 20% fat, 40 kg muscle"; save today again as 89,5 with the boxes empty; the row reads "89.5 kg, 20% fat, 40 kg muscle"; delete it, so later specs see no reading.

Run: `pnpm e2e e2e/progress.spec.ts`
Expected: PASS.

- [ ] **Step 7: Commit** `feat(progress): InBody readings on a weigh-in, and the burn from lean mass`

---

### Task 4: Weeks follow the goal in force

**Files:**
- Create: `src/server/goals.ts`
- Modify: `src/server/week.ts`, `src/server/profile.ts`, `src/domain/targets.ts`, `src/server/test-helpers.ts`, `src/app/(app)/settings/settings-form.tsx`, `settings/actions.ts`, `settings/settings-state.ts`, `settings/page.tsx`
- Test: `src/server/goals.test.ts`, `src/server/week.test.ts`, `src/server/profile.test.ts`, `src/server/day-ratings.test.ts`, `src/server/suggest.test.ts`, `src/domain/targets.test.ts`

**Interfaces:**
- Consumes: `goalInForce`, `paceKgPerWeek`, `planFatLoss`, `GoalContext` (Task 2); `loadBody` (Task 3).
- Produces, in `goals.ts`:
  ```ts
  export async function listGoals(db: Db, userId: string): Promise<GoalVersion[]>; // earliest first
  export type GoalScreen = {
    status: 'ok'; context: GoalContext; current: GoalVersion | null;
    weighedOn: Day | null; energyUnit: EnergyUnit;
  };
  export async function loadGoalScreen(db: Db, userId: string, now: Date): Promise<GoalScreen | { status: 'incomplete' }>;
  export type GoalChoice = { choice: 'recommended' | 'own'; targetWeightKg: number; targetDay: Day | null };
  export async function saveGoal(db: Db, userId: string, input: GoalChoice, now: Date): Promise<void>;
  ```
- Produces, in `week.ts`: `WeekResult` ok gains `goal: GoalVersion`; the incomplete result can be `missing: ['goal']`, reported only when the profile itself is complete.
- Produces, in `test-helpers.ts`: `setGoalPace(db: Db, userId: string, kgPerWeek: number, startDay = '2000-01-01'): Promise<void>`.
- Removes: `ProfileInput.goalKgPerWeek`, the `{ goalWarning }` result of `saveProfile` (now `Promise<void>`), `SettingsState.goalWarning`, `checkGoal`. `weeklyTargetDeficit` stays.

- [ ] **Step 1: Write the failing tests in `goals.test.ts`**

`now` is `2026-12-27T10:00:00Z`; the profile is the worked example (male, born 1991-06-15, 180 cm, start weight 80, no typed macros or floor), with `setGoalPace(db, userId, 1)`.

```ts
it('saves the recommended plan as a percentage, starting today', async () => {
  await saveGoal(db, userId, { choice: 'recommended', targetWeightKg: 72, targetDay: null }, now);
  const versions = await listGoals(db, userId);
  expect(versions).toHaveLength(2);
  expect(versions[1]).toEqual({
    kind: 'fat_loss', startDay: '2026-12-27', originDay: '2026-12-27', originWeightKg: 80,
    targetWeightKg: 72, targetDay: '2027-04-11', paceKind: 'percent', paceValue: 0.7,
  });
});

it('saves an own date as a fixed pace', async () => {
  await saveGoal(db, userId, { choice: 'own', targetWeightKg: 72, targetDay: '2027-02-21' }, now);
  expect((await listGoals(db, userId))[1]).toMatchObject({ paceKind: 'fixed', paceValue: 1, targetDay: '2027-02-21' });
});

it('replaces today’s version, and keeps the origin on a later change', async () => {
  await saveGoal(db, userId, { choice: 'recommended', targetWeightKg: 72, targetDay: null }, now);
  await saveGoal(db, userId, { choice: 'recommended', targetWeightKg: 74, targetDay: null }, now);
  expect(await listGoals(db, userId)).toHaveLength(2);
  const later = new Date('2027-01-20T10:00:00Z');
  await upsertWeighIn(db, userId, '2027-01-20', 78, later);
  await saveGoal(db, userId, { choice: 'recommended', targetWeightKg: 73, targetDay: null }, later);
  expect((await listGoals(db, userId))[2]).toMatchObject({ startDay: '2027-01-20', originDay: '2026-12-27', originWeightKg: 80 });
});

it('refuses a date that has become too fast, and saves nothing', async () => {
  const tomorrow = new Date('2026-12-28T10:00:00Z');
  const err = await saveGoal(db, userId, { choice: 'own', targetWeightKg: 72, targetDay: '2027-02-21' }, tomorrow).catch((e) => e);
  expect(err.fields.targetDay).toBe('That needs more than 1 kg a week. The earliest date is 22 Feb 2027.');
  expect(await listGoals(db, userId)).toHaveLength(1);
});
```

Also: own with no date gives `targetDay: 'Choose a date.'`; target 79.8 gives the `targetWeightKg` message; a malformed date and an unknown `choice` are ValidationErrors; an incomplete profile is refused; another owner's `listGoals` is empty after a save.

- [ ] **Step 2: Write the failing tests in `week.test.ts`**

```ts
it('asks for a goal once the profile is complete', async () => {
  await fillProfile(); // without its setGoalPace call
  expect(await loadWeekForecast(db, userId, WEEK, now)).toEqual({ status: 'incomplete', missing: ['goal'] });
});

it('a new goal moves the whole current week and no closed week', async () => {
  await fillProfile();
  await setGoalPace(db, userId, 1);
  await setGoalPace(db, userId, 0.5, '2026-12-16'); // Wednesday
  const target = async (start: Day) => {
    const r = await loadWeekForecast(db, userId, start, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    return r.forecast.targetDeficit;
  };
  expect(await target('2026-12-07')).toBe(7700);
  expect(await target(WEEK)).toBe(3850);
});
```

Also: a percent goal at 90 kg gives a target deficit close to 4,851.

Replace every `goalKgPerWeek: x` in the server tests with a `setGoalPace(db, userId, x)` call after `saveProfile`. No other expected figure in them may change: that is the proof that the backfilled goal behaves as the old number did. In `profile.test.ts` drop the goal warning and range tests.

- [ ] **Step 3: Run them and see them fail**

Run: `pnpm vitest run src/server src/domain/targets.test.ts`
Expected: FAIL, `goals` module and `setGoalPace` missing.

- [ ] **Step 4: Implement**

`build` uses `weeklyTargetDeficit(paceKgPerWeek(goal, weightKg), 0)`. `saveGoal` runs `planFatLoss` on a fresh context and maps `targetError` and `dateError` to `targetWeightKg` and `targetDay`; it upserts on `user_id, start_day`. The origin is kept when the latest version is fat loss and has one, else it is today and the weight now. Remove the Goal fieldset from the Settings form (Task 6 puts a summary there). In `loadDefaults`, take the floor from `loadBody` so it shows before a goal is set; macro placeholders read "Set your goal first" when only the goal is missing.

- [ ] **Step 5: Run everything and see it pass**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm lint`
Expected: PASS. (`e2e` stays broken until Task 6.)

- [ ] **Step 6: Commit** `feat(goal): each week uses the goal in force at the time`

---

### Task 5: Limit what a week can carry

**Files:**
- Modify: `src/domain/targets.ts`, `src/domain/forecast.ts`, `src/server/week.ts`, `src/components/forecast-strip-lines.ts`, `src/app/(app)/progress/page.tsx`, `progress/actions.ts`
- Test: `src/domain/targets.test.ts`, `src/domain/forecast.test.ts`, `src/components/forecast-strip.test.ts`, `src/server/week.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // targets.ts: a quarter of the target, and never enough to take the goal intake below zero
  export function carryLimit(weeklyTargetKcal: number, baselineKcal: number): number;
  // forecast.ts
  export function splitShortfall(shortfall: number, carryInKcal: number, limitKcal: number): { carryable: number; dropped: number };
  // forecast-strip-lines.ts
  export function carryOffer(f: WeekForecast, carryInKcal: number, limitKcal: number, unit: EnergyUnit): { label: string; carriedKcal: number } | null;
  ```
  `WeekResult` ok gains `carryLimitKcal: number`, the limit for the week after.

- [ ] **Step 1: Write the failing tests**

- `carryLimit(7700, 2226)` is 1925; `carryLimit(7700, 1150)` is 350 (7 x 1,150 less 7,700); `carryLimit(7700, 1000)` is 0.
- `splitShortfall(350, 200, 1000)` is `{ carryable: 150, dropped: 200 }`; `(5845, 0, 1925)` is `{ carryable: 1925, dropped: 3920 }`; `(100, 200, 1000)` is `{ carryable: 0, dropped: 100 }`.
- `carryOffer(floored(), 0, 100, 'kcal')` is `{ label: '100', carriedKcal: 100 }`. Existing calls pass 10,000 as the limit and keep their results.
- `week.test.ts`: a week with two missed days at 1 kg a week carries 1,925 and drops 3,920; running it again gives the same. With 1,500 already carried in it carries 1,925, drops 5,420, and the note reads "5,420 kcal could not be carried into this week and was dropped." A carry of 5,000 already stored still counts in full. "An undone carry is not dropped again" now compares with a week that never had one: both drop 3,920.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/domain src/components/forecast-strip.test.ts src/server/week.test.ts`
Expected: FAIL on the new and changed tests.

- [ ] **Step 3: Implement**

The limit uses next week's goal (`goalInForce` for `weekStart + 7`), this week's latest weight and baseline, and the target without any carry. `dropped` is the shortfall less what is carried. The action's message ends "X could not be carried and was dropped."

- [ ] **Step 4: Run them and see them pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit** `fix(week): carry at most a quarter of next week's target`

---

### Task 6: The Goal screen

**Files:**
- Create: `src/app/(app)/goal/page.tsx`, `goal/goal-form.tsx`, `goal/actions.ts`, `goal/sources.ts`, `src/components/goal-text.ts`, `e2e/goal.spec.ts`
- Modify: `src/components/nav-links.ts`, `src/components/profile-gate.tsx` and its four pages (Today, Week, Progress, eat-out), `settings/page.tsx`, `src/app/(app)/form-fields.ts`, `e2e/profile.ts`, `e2e/settings.spec.ts`, `e2e/profile-gate.spec.ts`
- Test: `src/components/goal-text.test.ts`, `src/components/nav-links.test.ts`

**Interfaces:**
- Consumes: `planFatLoss`, `PlanOption` (Task 2); `loadGoalScreen`, `saveGoal`, `GoalScreen` (Task 4).
- Produces:
  ```ts
  // nav-links.ts
  export function goalHref(from: 'progress' | 'settings', tab?: TabId): string; // /goal?from=settings&tab=week
  export function goalBack(from: string | string[] | undefined, tab: string | string[] | undefined): { href: string; label: string };
  // goal-text.ts
  export function goalSummary(goal: GoalVersion | null): string;
  export function optionText(o: PlanOption, unit: EnergyUnit): {
    pace: string; by: string; deficit: string; food: string; exercise: string; weekly: string;
    eat: string; macros: string; warning: string | null;
  };
  // goal/actions.ts: raw strings, so the server reads "72,5" as the form does
  export async function saveGoalAction(input: { choice: 'recommended' | 'own'; targetWeight: string; targetDay: string }):
    Promise<{ ok: true } | { errors: { targetWeightKg?: string; targetDay?: string; form?: string } }>;
  // profile-gate.tsx
  export function ProfileGate({ missing }: { missing: Missing[] }): ReactNode;
  ```

- [ ] **Step 1: Write the failing wording and link tests**

`goalSummary`:

| Goal | Text |
|---|---|
| none | No goal set yet. |
| fixed 1, no target | Fat loss, 1 kg a week. No target weight yet. |
| percent, 72 kg by 2027-04-11 | Fat loss to 72 kg by 11 Apr 2027, 0.7% of your weight a week. |
| fixed 0.5, 72.5 kg by 2027-02-21 | Fat loss to 72.5 kg by 21 Feb 2027, 0.5 kg a week. |

`optionText` for the worked example's own date in kcal: pace "1 kg a week", by "There by 21 Feb 2027", deficit "1,100 kcal a day", food "350 kcal", exercise "750 kcal", weekly "5,240 kcal a week", eat "1,760 kcal a day", macros "Protein 160 g, fat 64 g, carbs 135 g", warning "Faster than 1% of your weight a week. More of the loss may be muscle." The recommended card: pace "0.7% a week, 0.56 kg at first", deficit "620 kcal a day", food "350 kcal", exercise "270 kcal", warning "Over 500 kcal a day, so strength training and protein matter more." In kJ the 500 reads "2,090 kJ". The exercise figure is the rounded deficit less the rounded food figure, so the three always add up on screen.

`goalBack('progress')` goes to Progress; `goalBack('settings', 'week')` to `/settings?from=week`, "Back to Settings"; `goalBack('settings', 'nonsense')` to `/settings`; anything else to Progress.

- [ ] **Step 2: Run them and see them fail, implement, run them and see them pass**

Run: `pnpm vitest run src/components/goal-text.test.ts src/components/nav-links.test.ts`
Expected: FAIL first (module not found), PASS after.

- [ ] **Step 3: Update the e2e helpers and write the failing e2e tests**

- `e2e/profile.ts`: split out `fillSettings(page, unit, weightKg = '90')`. `setProfile` calls it, then, unless Settings already shows "0.5 kg a week", opens `/goal`, reads the weight now, sets target 80 and the date that makes it exactly 0.5 kg a week, and taps "Use my date".
- `profile-gate.spec.ts`: the empty-profile test stays. After it: with Settings filled in and no goal, `/today` and `/progress` show "Set a goal so LifeOS can work out what to eat." and a "Set a goal" link to `/goal?from=progress`.
- `settings.spec.ts`: call `setProfile` first, drop the goal field and its warning, and expect the goal summary with a "Change goal" link.
- `goal.spec.ts`, with a start weight of 80:
  1. Target 72 and a date 8 weeks out show the regions "Recommended" and "Your date", with "0.7% a week" and "1 kg a week", and the sentence "Both plans eat the same because food is already at your minimum".
  2. Target "72,5" shows a recommended card; "40" shows the lowest-target message and no cards.
  3. A date 2 weeks out shows the too-fast message; tapping "Use" with the offered date fills the box and shows the card.
  4. "Use my date" lands on Progress, and Today's balance then reads "Target 1,100".
  5. Nothing scrolls sideways at 360 px.

- [ ] **Step 4: Run them and see them fail**

Run: `pnpm e2e e2e/profile-gate.spec.ts e2e/goal.spec.ts e2e/settings.spec.ts`
Expected: FAIL, `/goal` is not found.

- [ ] **Step 5: Build the screen**

- Layout as in the spec's sketch, without the kind buttons; the page title is "Goal" and the section "Lose fat". The two cards stack on a phone, recommended first.
- `GoalForm` is a client component that calls `planFatLoss` with `typedNumber` on each keystroke. Boxes start with the current target, and the current date when the pace is fixed and the date is still ahead.
- "Weight now 80 kg (weighed 26 Dec)", or "(your starting weight)" with no weigh-in. Over 14 days old: "Your last weigh-in was N days ago. A new one makes this plan more accurate." with a link to Progress.
- Under the cards: "Both plans eat the same because food is already at your minimum of 1,760 kcal. The difference is all exercise." when both are `atMinimum`. Always: "These are the figures to start with. They come down as your weight does."
- With typed macros: "Protein, fat or carbs you typed in Settings are used here."
- "Where these figures come from" uses `MoreDetail` and lists the spec's evidence table in short form, each row with its link, and the sentence that pace figures come from small trials and expert reviews. Links and text live in `sources.ts`.
- Save buttons are off when offline or saving, with "Setting a goal needs a connection." Saving goes through `attempt`; success moves to `/progress`. Field errors from the server show under their boxes.
- `revalidateScreens` also covers `/goal` and `/settings`.
- Settings shows a "Goal" panel above the form with `goalSummary` and a "Change goal" or "Set a goal" link carrying the tab it came from.

- [ ] **Step 6: Run them and see them pass, and look at the screen**

Run the Step 4 command. Expected: PASS. Take a 360 px screenshot of `/goal` with both cards and read it for wrapped figures and tap-target size.

- [ ] **Step 7: Commit** `feat(goal): a Goal screen with the recommended pace beside your own date`

---

### Task 7: The Progress card and the full check

**Files:**
- Create: `src/components/goal-card.tsx`
- Modify: `src/components/goal-text.ts`, `src/app/(app)/progress/page.tsx`
- Test: `src/components/goal-text.test.ts`, `e2e/goal.spec.ts`

**Interfaces:**
- Consumes: `week.goal` (Task 4); `finishDay` (Task 2); `leanKg` (Task 3); `goalHref` (Task 6).
- Produces:
  ```ts
  export type GoalCardText = {
    /** 0 to 1, or null with no target or no origin. */
    progress: number | null;
    from: string | null; to: string | null;
    headline: string; detail: string; body: string | null;
  };
  /** `weighIns` is every weigh-in, earliest first. */
  export function goalCardText(goal: GoalVersion, weighIns: WeighIn[], weightKg: number, today: Day): GoalCardText;
  ```

- [ ] **Step 1: Write the failing tests**

With the recommended goal from 80 to 72 kg by 2027-04-11, origin 2026-12-27:

| Case | Headline | Detail |
|---|---|---|
| 76.4 kg on 2027-02-14 | 76.4 kg, 45% there | On course for 15 Apr 2027. Target 11 Apr 2027. |
| 81 kg on 2027-01-03 | 81 kg, 0% there | On course for 1 May 2027. Target 11 Apr 2027. |
| one weigh-in at 72 or under | 72 kg, 100% there | One more weigh-in at 72 kg or under and you are there. |
| last two at 72 or under | 71.8 kg, 100% there | You have reached 72 kg. |
| 2027-04-12, not there yet | 73 kg, 88% there | Your target date, 11 Apr 2027, has passed. Set a new one. |
| migrated goal | Losing 1 kg a week | Set a target weight. |

Both course dates come from `finishDay`: 60 days from 14 Feb, 118 from 3 Jan. Body line: null with no reading; "Body fat 18.1%, lean 62.6 kg, muscle 35.4 kg" with one; with a first reading since the origin of 80 kg, 20%, 36 kg it reads "Body fat 18.1% (down 1.9), lean 62.6 kg (down 1.4), muscle 35.4 kg (down 0.6)"; muscle is left out when never given; a figure that has not moved reads "(no change)". Readings before the origin are ignored for the change.

- [ ] **Step 2: Run them and see them fail, implement, run them and see them pass**

Run: `pnpm vitest run src/components/goal-text.test.ts`
Expected: FAIL first, PASS after.

- [ ] **Step 3: Put the card on Progress**

A panel titled "Fat loss" above Weight, with a "Change" link (`goalHref('progress')`), the bar from start to target weight, headline, detail and body line. The bar is a `role="progressbar"` with `aria-valuenow` and a label. The page now loads every weigh-in once; the list and trend keep their 30 days.

Add to `goal.spec.ts`: after saving, Progress shows "Fat loss", "0% there" and "Target", and "Change" opens the Goal screen with the target filled in; Back returns to Progress.

- [ ] **Step 4: Run the full check**

Run in parallel where the machine allows: `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm lint`. Then `pnpm e2e`, then `pnpm e2e:pwa` (they share build folders and must not overlap).
Expected: all PASS. Look at 360 px screenshots of Progress with and without a body line, and of the migrated goal.

- [ ] **Step 5: Commit** `feat(progress): goal card with progress, course and body figures`

---

## After release

The owner checks on their phone: past weeks unchanged on Progress, a goal set from the Goal screen, an InBody reading saved, and Today's target following the new goal. Steps 2 and 3 of the spec get their own plans.
