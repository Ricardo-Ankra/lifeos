# LifeOS Plan 1: Skeleton and Forecast Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in, installable phone app where the owner sets their profile and goal, logs weigh-ins, food (typed numbers) and workouts by hand, and sees whether the week is on track to hit the fat-loss target and what each remaining day needs.

**Architecture:** A pnpm workspace with one Next.js App Router app in `apps/web`. All forecast maths lives in pure TypeScript modules under `src/domain` with no I/O, so it is tested exhaustively with Vitest. Server data functions under `src/server` take a Drizzle `Db` and a user ID, and are tested against an in-memory PGlite Postgres. Pages call those functions from server components and server actions. Local development runs on a PGlite file database, so nothing needs an outside account until the deploy task.

**Tech Stack:** Next.js (current stable, App Router, Turbopack), React, TypeScript strict, Tailwind CSS, Drizzle ORM and drizzle-kit, `pg` (node-postgres) for Neon in production, `@electric-sql/pglite` for development and tests, Better Auth (email and password), zod, Vitest, Playwright, pnpm 11, Node 22.

**Spec:** `docs/superpowers/specs/2026-12-14-lifeos-design.md` (approved 2026-12-14). Read sections 4, 5, 7.1 to 7.3, 7.9 and 7.10 before starting.

## Roadmap (one plan per build step)

| Plan | Build step (spec 7.11) | Written when |
|---|---|---|
| **1 (this plan)** | Skeleton, sign-in, PWA, profile and goal, weigh-ins, forecast engine, manual food and workouts | Now |
| 2 | Meal builder: AI parsing, canonical ingredients, USDA and Open Food Facts nutrition | After plan 1 is merged |
| 3 | Week planner, household eaters, one-tap logging, offline confirm and skip | After plan 2 |
| 4 | `packages/shops` adapters, `apps/price-collector`, saved catalogue, shopping list, manual price fallback. Blocked on spec open items 1 and 2 (shop terms, Checkers block) | After plan 3 and the owner's terms check |
| 5 | Strava OAuth, webhook, daily sync fallback | After plan 3 (independent of 4) |
| 6 | Cheat-meal helper with AI web search | After plan 2 |

The forecast engine in this plan already accepts planned meals (spec 7.3 intake rules), so plan 3 only has to feed it data.

## Global Constraints

- TypeScript `strict: true`. No `any` in `src/domain`.
- All user-facing copy in South African English (organise, colour, programme). No em dashes, en dashes or Unicode minus signs anywhere in copy, code comments or docs; write ranges as "0.25 to 1.0".
- Time zone Africa/Johannesburg for every day and week calculation. Weeks run Monday to Sunday.
- Energy is stored and computed in kcal. 1 kcal = 4.184 kJ. Display kcal by default, kJ when the profile's unit is `kj`. Thousands separator is a comma, as in the spec's examples ("7,700").
- 1 kg of fat = 7,700 kcal.
- Entries made between 00:00 and 04:00 local time default to the previous day.
- Every screen works one-handed on a phone at 360 px wide.
- No secrets in the repo. `.env*` files except `.env.example` are git-ignored. The owner's email address never appears in committed files.
- One account. No public sign-up route. Every table except the auth tables carries `user_id`.
- Strava data never goes into any AI prompt (not exercised in this plan, but no code here may assume otherwise).
- Server functions validate all input with zod and reject, never clamp, out-of-range values.

## Review Focus

1. **The last hours of Sunday.** With under half a day left, the "per day" catch-up figure would divide by almost nothing and show absurd numbers. Expected: the strip says the week closes tonight and shows no per-day figure. Pinned in Task 4 (tests "shows no per-day figure when the week is closing" and "handles a week that is over").
2. **Late-night entries across the week boundary.** Food logged at 01:00 on a Monday belongs to the previous Sunday and so to the previous week. Expected: it counts in last week's forecast, not this week's. Pinned in Task 2 and Task 7 (`addFoodEntry` default day).
3. **Profile not filled in yet.** On first sign-in there is no height, birth date or weight. Expected: Today and Progress ask the owner to finish their profile instead of showing NaN or zero burn. Pinned in Task 7 (`loadWeekForecast` returns `incomplete`) and Task 9.
4. **A goal that cannot be met safely.** For a sedentary 90 kg man, 1 kg a week needs about 1,126 kcal a day, which is below his floor. Expected: the app shows the floor as the target, states the weekly shortfall, and offers to carry it once. Pinned in Task 3 (`dailyTargetIntake` floor) and Task 4 (`floor binds`).
5. **Values typed in kJ.** A label says 1,250 kJ. Expected: if the profile unit is kJ, the entry is converted once on save (298.76 kcal) and shows as 1,250 kJ again, with no drift after editing. Pinned in Task 7 (`kJ round trip`).

---

## File Structure

```
package.json                     workspace root scripts
pnpm-workspace.yaml
.gitignore  .nvmrc  README.md
apps/web/
  package.json  next.config.ts  tsconfig.json  vitest.config.ts  drizzle.config.ts  playwright.config.ts
  .env.example
  drizzle/                       generated migrations (committed)
  scripts/migrate.ts             applies migrations to whichever DB the env points at
  scripts/create-owner.ts        creates the single account
  public/sw.js  public/icons/    service worker and app icons
  src/domain/                    pure logic, no I/O
    dates.ts      local day, log day, week start, elapsed fraction, age
    energy.ts     BMR, baseline burn, net exercise, kJ/kcal, formatting
    targets.ts    floor, weekly and daily targets, macros, goal check, weigh-in trend
    forecast.ts   computeWeekForecast, splitShortfall
  src/db/
    auth-schema.ts               Better Auth tables (generated by its CLI)
    schema.ts                    app tables
    client.ts                    getDb(): node-postgres if DATABASE_URL, else PGlite file
    test-db.ts                   createTestDb(): in-memory PGlite with migrations applied
  src/auth/
    auth.ts                      createAuth(db), auth singleton
    auth-client.ts               browser client
    session.ts                   requireOwner()
  src/server/
    profile.ts  weigh-ins.ts  food-log.ts  workouts.ts  week.ts
  src/proxy.ts                   redirects signed-out requests to /sign-in
  src/app/
    api/auth/[...all]/route.ts
    sign-in/page.tsx
    (app)/layout.tsx             bottom tabs, profile gate
    (app)/today/page.tsx  (app)/today/actions.ts
    (app)/progress/page.tsx  (app)/progress/actions.ts
    (app)/settings/page.tsx  (app)/settings/actions.ts
    manifest.ts  offline/page.tsx
  src/components/
    bottom-tabs.tsx  forecast-strip.tsx  energy-text.tsx  entry-forms.tsx  sw-register.tsx
  e2e/
    global-setup.ts  settings.spec.ts  today.spec.ts  progress.spec.ts  pwa.spec.ts
```

Domain tests sit beside their modules (`dates.test.ts` and so on). Server tests sit beside theirs (`src/server/profile.test.ts` and so on).

---

### Task 1: Repository and workspace

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `.gitignore`, `.nvmrc`, `README.md`
- Create: `apps/web/` via create-next-app
- Create: `apps/web/vitest.config.ts`, `apps/web/src/domain/sanity.test.ts`

**Interfaces:**
- Produces: root scripts `pnpm test` (runs `pnpm -r test`), `pnpm dev` (runs `pnpm --filter web dev`), `pnpm build`. Web package scripts `test` (`vitest run`), `test:watch`, `dev`, `build`, `lint`.

- [ ] **Step 1: Initialise git and the workspace root**

In `c:\Users\ricar\OneDrive\Desktop\LifeOS`: `git init -b main`. Root `package.json` with `"private": true`, `"packageManager": "pnpm@11.20.0"`, `"engines": { "node": ">=22" }` and the scripts above. `pnpm-workspace.yaml` lists `apps/*` and `packages/*`. `.nvmrc` holds `22`. `.gitignore` covers `node_modules`, `.next`, `.data`, `.env*` with `!.env.example`, `test-results`, `playwright-report`, `*.tsbuildinfo`.

- [ ] **Step 2: Scaffold the web app**

Run from the root: `pnpm create next-app@latest apps/web --ts --tailwind --eslint --app --src-dir --turbopack --import-alias "@/*" --use-pnpm --skip-install`, then `pnpm install`. Confirm `tsconfig.json` has `"strict": true`.

- [ ] **Step 3: Add Vitest and a sanity test**

`pnpm --filter web add -D vitest vite-tsconfig-paths`. `vitest.config.ts` uses the tsconfig paths plugin, `environment: 'node'`, `include: ['src/**/*.test.ts']`. `src/domain/sanity.test.ts` asserts `1 + 1 === 2`.

- [ ] **Step 4: Verify**

Run: `pnpm test` then `pnpm build`
Expected: 1 test passes; the Next.js build finishes with no type errors.

- [ ] **Step 5: README and commit**

`README.md`: one paragraph on what LifeOS is, prerequisites (Node 22, pnpm 11), `pnpm install`, `pnpm dev`, `pnpm test`, and a link to the spec and this plan.

```bash
git add -A
git commit -m "chore: pnpm workspace with Next.js web app and Vitest"
```

The first commit includes `docs/superpowers/specs/` and `docs/superpowers/plans/`.

---

### Task 2: Dates in Africa/Johannesburg

**Files:**
- Create: `apps/web/src/domain/dates.ts`
- Test: `apps/web/src/domain/dates.test.ts`
- Delete: `apps/web/src/domain/sanity.test.ts`

**Interfaces:**
- Produces (all days are `'YYYY-MM-DD'` strings, type alias `Day = string`):
  - `localDay(instant: Date): Day`
  - `localMinutes(instant: Date): number` (minutes since local midnight, 0 to 1439)
  - `logDayFor(instant: Date): Day` (previous day when local time is before 04:00)
  - `addDays(day: Day, n: number): Day`
  - `weekStartOf(day: Day): Day` (the Monday on or before `day`)
  - `weekDays(weekStart: Day): Day[]` (7 days)
  - `elapsedFraction(now: Date, day: Day): number` (time since that day's local midnight over 24 h, clamped 0 to 1)
  - `ageOn(birthDate: Day, day: Day): number` (whole years)

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { logDayFor, weekStartOf, weekDays, elapsedFraction, ageOn, addDays, localDay } from './dates';

describe('logDayFor', () => {
  it('keeps 23:59 on the same day', () => {
    expect(logDayFor(new Date('2026-12-14T21:59:00Z'))).toBe('2026-12-14');
  });
  it('moves 00:30 and 03:59 to the previous day', () => {
    expect(logDayFor(new Date('2026-12-14T22:30:00Z'))).toBe('2026-12-14');
    expect(logDayFor(new Date('2026-12-15T01:59:00Z'))).toBe('2026-12-14');
  });
  it('starts the new day at 04:00', () => {
    expect(logDayFor(new Date('2026-12-15T02:00:00Z'))).toBe('2026-12-15');
  });
  it('puts Monday 01:00 into the previous week', () => {
    const day = logDayFor(new Date('2026-12-13T23:00:00Z')); // Mon 14 Dec 01:00 local
    expect(day).toBe('2026-12-13');
    expect(weekStartOf(day)).toBe('2026-12-07');
  });
});

describe('weeks', () => {
  it('finds the Monday', () => {
    expect(weekStartOf('2026-12-14')).toBe('2026-12-14');
    expect(weekStartOf('2026-12-20')).toBe('2026-12-14');
  });
  it('lists seven days across a month end', () => {
    expect(weekDays('2026-12-28')).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
    ]);
  });
  it('adds days', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});

describe('elapsedFraction', () => {
  it('is 0.5 at local noon', () => {
    expect(elapsedFraction(new Date('2026-12-17T10:00:00Z'), '2026-12-17')).toBe(0.5);
  });
  it('is clamped to 1 for the log day during the 00:00 to 04:00 window', () => {
    expect(elapsedFraction(new Date('2026-12-17T23:00:00Z'), '2026-12-17')).toBe(1);
  });
  it('is 0 for a future day', () => {
    expect(elapsedFraction(new Date('2026-12-17T10:00:00Z'), '2026-12-18')).toBe(0);
  });
});

describe('ageOn and localDay', () => {
  it('counts whole years', () => {
    expect(ageOn('1990-12-15', '2026-12-14')).toBe(35);
    expect(ageOn('1990-12-14', '2026-12-14')).toBe(36);
  });
  it('uses local midnight, not UTC', () => {
    expect(localDay(new Date('2026-12-14T22:30:00Z'))).toBe('2026-12-15');
  });
});
```

- [ ] **Step 2: Run and see it fail**

Run: `pnpm --filter web exec vitest run src/domain/dates.test.ts`
Expected: FAIL, cannot resolve `./dates`.

- [ ] **Step 3: Implement `dates.ts`**

Read local parts with `Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', hourCycle: 'h23', ... }).formatToParts`. Do day arithmetic on `Date.UTC(y, m - 1, d)` values so it is free of the machine's time zone. No date library.

- [ ] **Step 4: Run and see it pass**

Run: `pnpm --filter web exec vitest run src/domain/dates.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/domain
git commit -m "feat(domain): local day, log day and week helpers for Africa/Johannesburg"
```

---

### Task 3: Energy, targets and the weigh-in trend

**Files:**
- Create: `apps/web/src/domain/energy.ts`, `apps/web/src/domain/targets.ts`
- Test: `apps/web/src/domain/energy.test.ts`, `apps/web/src/domain/targets.test.ts`

**Interfaces:**
- Consumes: `Day`, `addDays` from Task 2.
- Produces:
  - `type Sex = 'male' | 'female'`; `type EnergyUnit = 'kcal' | 'kj'`
  - `bmr(p: { sex: Sex; weightKg: number; heightCm: number; age: number }): number`
  - `baselineBurn(bmrKcal: number): number` (`bmr × 1.2`)
  - `netExerciseKcal(a: { kcal: number; hours: number }, baselineKcal: number): number` (never below 0)
  - `kjToKcal(kj: number): number`, `kcalToKj(kcal: number): number`
  - `formatEnergy(kcal: number, unit: EnergyUnit, roundTo?: 1 | 10): string`
  - `safetyFloor(p: { sex: Sex; bmrKcal: number; ownerFloorKcal: number | null }): number`
  - `weeklyTargetDeficit(goalKgPerWeek: number, carryInKcal: number): number`
  - `dailyTargetIntake(baselineKcal: number, weeklyDeficitKcal: number, floorKcal: number): { intake: number; floorBinds: boolean }`
  - `defaultMacros(weightKg: number, intakeKcal: number): { proteinG: number; fatG: number; carbsG: number }`
  - `checkGoal(goalKgPerWeek: number, weightKg: number): { ok: boolean; warning: boolean }`
  - `minOwnerFloor(sex: Sex, bmrKcal: number): number` (the value the owner's floor may not go below; same as `safetyFloor` with no owner floor)
  - `type WeighIn = { day: Day; weightKg: number }`
  - `sevenDayAverage(weighIns: WeighIn[], day: Day): number | null`
  - `currentWeight(weighIns: WeighIn[], fallbackKg: number | null): number | null` (latest weigh-in by day, else the fallback)

- [ ] **Step 1: Write the failing tests**

`energy.test.ts`:

```ts
expect(bmr({ sex: 'male', weightKg: 90, heightCm: 180, age: 35 })).toBe(1855);
expect(bmr({ sex: 'female', weightKg: 70, heightCm: 165, age: 30 })).toBe(1420.25);
expect(baselineBurn(1855)).toBeCloseTo(2226, 6);
expect(netExerciseKcal({ kcal: 600, hours: 1 }, 2226)).toBeCloseTo(507.25, 6);
expect(netExerciseKcal({ kcal: 50, hours: 1 }, 2226)).toBe(0);
expect(kjToKcal(4184)).toBeCloseTo(1000, 9);
expect(kcalToKj(1000)).toBeCloseTo(4184, 9);
expect(formatEnergy(1783.3, 'kcal')).toBe('1,783 kcal');
expect(formatEnergy(1783.3, 'kj')).toBe('7,461 kJ');
expect(formatEnergy(1266.67, 'kcal', 10)).toBe('1,270 kcal');
```

`targets.test.ts`:

```ts
expect(safetyFloor({ sex: 'male', bmrKcal: 1855, ownerFloorKcal: null })).toBe(1855);
expect(safetyFloor({ sex: 'male', bmrKcal: 1400, ownerFloorKcal: null })).toBe(1500);
expect(safetyFloor({ sex: 'female', bmrKcal: 1100, ownerFloorKcal: null })).toBe(1200);
expect(safetyFloor({ sex: 'male', bmrKcal: 1855, ownerFloorKcal: 2000 })).toBe(2000);
expect(safetyFloor({ sex: 'male', bmrKcal: 1855, ownerFloorKcal: 1600 })).toBe(1855); // can be raised, not lowered

expect(weeklyTargetDeficit(1, 0)).toBe(7700);
expect(weeklyTargetDeficit(0.5, 800)).toBe(4650);

expect(dailyTargetIntake(3050, 7700, 1600)).toEqual({ intake: 1950, floorBinds: false });
expect(dailyTargetIntake(2226, 7700, 1855)).toEqual({ intake: 1855, floorBinds: true });

expect(defaultMacros(90, 2000)).toEqual({ proteinG: 180, fatG: 72, carbsG: 158 });
expect(defaultMacros(90, 1200).carbsG).toBe(0); // never negative

expect(checkGoal(1.2, 90)).toEqual({ ok: false, warning: false });
expect(checkGoal(0.2, 90)).toEqual({ ok: false, warning: false });
expect(checkGoal(1.0, 90)).toEqual({ ok: true, warning: true });  // above 1% of 90 kg
expect(checkGoal(0.5, 90)).toEqual({ ok: true, warning: false });

const w = [
  { day: '2026-12-01', weightKg: 95 },   // outside the 7 days
  { day: '2026-12-08', weightKg: 91 },
  { day: '2026-12-10', weightKg: 90 },
  { day: '2026-12-14', weightKg: 89 },
];
expect(sevenDayAverage(w, '2026-12-14')).toBe(90);
expect(sevenDayAverage(w, '2026-11-01')).toBeNull();
expect(currentWeight(w, 100)).toBe(89);
expect(currentWeight([], 100)).toBe(100);
expect(currentWeight([], null)).toBeNull();
```

Wrap these in `describe`/`it` blocks named after each function.

- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter web exec vitest run src/domain/energy.test.ts src/domain/targets.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `energy.ts` and `targets.ts`**

Formulas are in spec 7.3. Macros: protein 2.0 g/kg, fat 0.8 g/kg, carbs = remaining kcal / 4, rounded to whole grams, minimum 0. `formatEnergy` uses `Intl.NumberFormat('en-US')` for the comma separator and rounds to the nearest `roundTo` (default 1). The 7-day window is `day` and the 6 days before it.

- [ ] **Step 4: Run and see them pass**

Run: `pnpm --filter web exec vitest run src/domain`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/domain
git commit -m "feat(domain): BMR, burn, targets, safety floor, macros and weigh-in trend"
```

---

### Task 4: The week forecast engine

**Files:**
- Create: `apps/web/src/domain/forecast.ts`
- Test: `apps/web/src/domain/forecast.test.ts`

**Interfaces:**
- Consumes: Task 2 (`logDayFor`, `localMinutes`, `weekDays`, `elapsedFraction`), Task 3 (`netExerciseKcal`).
- Produces:

```ts
export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const SLOT_TIMES: Record<Slot, number | null> = { breakfast: 9 * 60, lunch: 14 * 60, dinner: 20 * 60, snack: null }; // minutes; snack counts only once the day is over

export type DayInput = {
  day: Day;
  food: { kcal: number }[];                                       // logged entries, including confirmed planned meals
  planned: { kcal: number; slot: Slot; skipped: boolean }[];      // planned meals not yet confirmed
  exercise: { kcal: number; hours: number }[];                    // gross activity kcal
};

export type WeekInput = {
  weekStart: Day;
  now: Date;
  baselineKcal: number;       // BMR × 1.2
  floorKcal: number;          // from safetyFloor
  goalDeficitKcal: number;    // goal kg × 7,700, before carry-in
  carryInKcal: number;
  days: DayInput[];           // exactly the 7 days of the week, in order
};

export type DayFlag = 'unconfirmed' | 'neutral';
export type DayResult = {
  day: Day; status: 'past' | 'today' | 'future';
  intake: number; burn: number; deficit: number;   // deficit = burn - intake, positive is good
  flags: DayFlag[];
};

export type WeekForecast = {
  targetDeficit: number;        // goalDeficitKcal + carryInKcal
  dailyTarget: { intake: number; floorBinds: boolean };
  soFar: number; pace: number; gap: number;          // gap > 0 means behind
  elapsedDays: number; remainingDays: number;
  perDayNeeded: number | null;  // null when remainingDays < 0.5
  intakeNeeded: number | null;  // baselineKcal - perDayNeeded
  recommendedIntake: number | null;  // max(intakeNeeded, floorKcal)
  floorBinds: boolean;          // recommendedIntake > intakeNeeded
  shortfall: number;            // (recommendedIntake - intakeNeeded) × remainingDays, else 0
  projected: number;
  days: DayResult[];
};

export function computeWeekForecast(input: WeekInput): WeekForecast;
export function splitShortfall(shortfall: number, carryInKcal: number): { carryable: number; dropped: number };
```

Rules the implementer cannot infer (all in deficit terms, positive = deficit):

- `today = logDayFor(now)`; days before it are `past`, after it `future`. A week entirely before `today` has every day `past`.
- `elapsedDays` = number of past days + `elapsedFraction(now, today)` when `today` is in the week; `remainingDays = 7 - elapsedDays`.
- **Past day:** intake = food + planned meals not skipped. Flag `unconfirmed` if any planned meal is not skipped. If a past day has no food and no planned meals, intake = `dailyTarget.intake` and flag `neutral`. Burn = baseline + net exercise.
- **Today:** intake = food + planned meals not skipped whose slot time is at or before `localMinutes(now)` (snacks only if `today` is no longer the local calendar day, i.e. during the 00:00 to 04:00 window). Burn = baseline × fraction + net exercise logged today. No `neutral` rule for today.
- **Future day:** intake = food + planned meals not skipped; if both are empty, `dailyTarget.intake`. Burn = baseline + net exercise already logged for it.
- `soFar` = sum of past and today deficits. `pace = targetDeficit × elapsedDays / 7`. `gap = pace - soFar`.
- `projected` = past deficits + today's full-day deficit + future deficits. Today's full-day deficit uses burn = baseline + net exercise and intake = food + all planned meals not skipped, or `dailyTarget.intake` when today has neither.
- `dailyTarget = dailyTargetIntake(baselineKcal, targetDeficit, floorKcal)` from Task 3.
- `splitShortfall`: the carried-in part is dropped first. `carryable = max(0, shortfall - carryIn)`, `dropped = min(shortfall, carryIn)`.

- [ ] **Step 1: Write the failing tests**

Use a helper `week(overrides)` that builds a `WeekInput` with `weekStart: '2026-12-14'`, `baselineKcal: 3050`, `floorKcal: 1600`, `goalDeficitKcal: 7700`, `carryInKcal: 0`, and seven empty `DayInput`s. Tests:

```ts
it('matches the spec example strip', () => {
  // Fri 00:00 local, so today is Thursday with fraction 1 and elapsedDays = 4
  const f = computeWeekForecast(week({
    now: new Date('2026-12-17T22:00:00Z'),
    food: { '2026-12-14': [2075], '2026-12-15': [2075], '2026-12-16': [2075], '2026-12-17': [2075] },
  }));
  expect(f.soFar).toBeCloseTo(3900, 6);
  expect(f.pace).toBeCloseTo(4400, 6);
  expect(f.gap).toBeCloseTo(500, 6);
  expect(f.remainingDays).toBeCloseTo(3, 6);
  expect(f.perDayNeeded).toBeCloseTo(1266.667, 2);
  expect(f.intakeNeeded).toBeCloseTo(1783.333, 2);
  expect(f.recommendedIntake).toBeCloseTo(1783.333, 2);
  expect(f.floorBinds).toBe(false);
  expect(f.shortfall).toBe(0);
});

it('floor binds and states the shortfall', () => {
  const f = computeWeekForecast(week({ now: new Date('2026-12-17T22:00:00Z'), floorKcal: 1900, food: /* as above */ }));
  expect(f.recommendedIntake).toBe(1900);
  expect(f.floorBinds).toBe(true);
  expect(f.shortfall).toBeCloseTo(350, 2);
});

it('counts today\'s planned meals only after their slot time', () => {
  // Wed 15:00 local
  const f = computeWeekForecast(week({
    now: new Date('2026-12-16T13:00:00Z'),
    planned: { '2026-12-16': [['breakfast', 400], ['lunch', 600], ['dinner', 700], ['snack', 200]] },
  }));
  const wed = f.days[2];
  expect(wed.status).toBe('today');
  expect(wed.intake).toBe(1000);
  expect(wed.burn).toBeCloseTo(1906.25, 6);
});

it('counts unconfirmed past planned meals as eaten and flags the day; skipped meals do not count', () => {
  const f = computeWeekForecast(week({
    now: new Date('2026-12-16T13:00:00Z'),
    planned: { '2026-12-14': [['lunch', 600], ['dinner', 700, 'skipped']] },
  }));
  expect(f.days[0].intake).toBe(600);
  expect(f.days[0].flags).toEqual(['unconfirmed']);
});

it('treats an empty past day as eating at the daily target and flags it neutral', () => {
  const f = computeWeekForecast(week({ now: new Date('2026-12-16T13:00:00Z') }));
  expect(f.dailyTarget).toEqual({ intake: 1950, floorBinds: false });
  expect(f.days[0].intake).toBe(1950);
  expect(f.days[0].deficit).toBeCloseTo(1100, 6);
  expect(f.days[0].flags).toEqual(['neutral']);
});

it('adds net exercise to burn', () => {
  const f = computeWeekForecast(week({
    now: new Date('2026-12-16T13:00:00Z'),
    food: { '2026-12-14': [2000] }, exercise: { '2026-12-14': [[600, 1]] },
  }));
  expect(f.days[0].burn).toBeCloseTo(3050 + 600 - 3050 / 24, 6);
});

it('includes carry-in in the target', () => {
  const f = computeWeekForecast(week({ now: new Date('2026-12-16T13:00:00Z'), carryInKcal: 350 }));
  expect(f.targetDeficit).toBe(8050);
});

it('projects empty future days at the daily target', () => {
  const f = computeWeekForecast(week({ now: new Date('2026-12-14T08:00:00Z') })); // Mon 10:00
  // every day, today included, counts at the daily target: 7 x 1,100
  expect(f.projected).toBeCloseTo(7700, 4);
});

it('shows no per-day figure when the week is closing', () => {
  const f = computeWeekForecast(week({ now: new Date('2026-12-20T21:00:00Z') })); // Sun 23:00
  expect(f.remainingDays).toBeLessThan(0.5);
  expect(f.perDayNeeded).toBeNull();
  expect(f.intakeNeeded).toBeNull();
  expect(f.recommendedIntake).toBeNull();
  expect(f.shortfall).toBe(0);
});

it('handles a week that is over', () => {
  const f = computeWeekForecast(week({ now: new Date('2026-12-22T08:00:00Z') }));
  expect(f.days.every((d) => d.status === 'past')).toBe(true);
  expect(f.elapsedDays).toBe(7);
  expect(f.perDayNeeded).toBeNull();
});

it('splits a shortfall, dropping the carried-in part first', () => {
  expect(splitShortfall(350, 200)).toEqual({ carryable: 150, dropped: 200 });
  expect(splitShortfall(100, 200)).toEqual({ carryable: 0, dropped: 100 });
  expect(splitShortfall(350, 0)).toEqual({ carryable: 350, dropped: 0 });
});
```

- [ ] **Step 2: Run and see it fail**

Run: `pnpm --filter web exec vitest run src/domain/forecast.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `computeWeekForecast` and `splitShortfall` in `forecast.ts`**

Throw an `Error` if `days.length !== 7` or the days do not match `weekDays(weekStart)`.

- [ ] **Step 4: Run and see it pass**

Run: `pnpm --filter web exec vitest run src/domain`
Expected: PASS, all domain tests.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/domain
git commit -m "feat(domain): week forecast engine with pace, gap, catch-up, floor and carry-over"
```

---

### Task 5: Database schema, client and test harness

**Files:**
- Create: `apps/web/src/db/schema.ts`, `apps/web/src/db/auth-schema.ts`, `apps/web/src/db/client.ts`, `apps/web/src/db/test-db.ts`, `apps/web/drizzle.config.ts`, `apps/web/scripts/migrate.ts`, `apps/web/.env.example`
- Modify: `apps/web/next.config.ts` (add `serverExternalPackages: ['@electric-sql/pglite']`), `apps/web/package.json` (scripts)
- Test: `apps/web/src/db/schema.test.ts`

**Interfaces:**
- Produces:
  - `type Db = PgDatabase<PgQueryResultHKT, typeof schema>` (exported from `client.ts`; both the node-postgres and PGlite Drizzle instances satisfy it)
  - `getDb(): Db` (singleton; uses node-postgres with `DATABASE_URL` when set; otherwise PGlite at `PGLITE_DIR`, default `.data/pglite`; throws if neither is available and `NODE_ENV === 'production'`)
  - `createTestDb(): Promise<Db>` (fresh in-memory PGlite with all migrations in `drizzle/` applied)
  - Tables, exported from `schema.ts` (all with `user_id text not null references user(id) on delete cascade` unless noted):
    - `profile`: `user_id` primary key, `sex` (`'male' | 'female'`, nullable until set), `birth_date date`, `height_cm double precision`, `start_weight_kg double precision`, `goal_kg_per_week double precision not null default 1.0`, `owner_floor_kcal integer`, `protein_g integer`, `fat_g integer`, `carbs_g integer` (null means use the default), `energy_unit` (`'kcal' | 'kj'`, default `'kcal'`), `updated_at`
    - `weigh_in`: `id uuid pk default random`, `user_id`, `day date not null`, `weight_kg double precision not null`, `created_at`; unique `(user_id, day)`
    - `plan_week`: `id uuid pk`, `user_id`, `week_start date not null`, `carry_in_kcal integer not null default 0`, `carry_note text`; unique `(user_id, week_start)`
    - `food_log`: `id uuid pk`, `user_id`, `day date not null`, `logged_at timestamptz not null`, `source` (`'manual' | 'planned' | 'text' | 'cheat'`), `name text not null`, `kcal double precision not null`, `protein_g`, `carbs_g`, `fat_g double precision` (nullable), `entered_unit` (`'kcal' | 'kj'`), `entered_value double precision not null`, `is_estimate boolean not null default false`, `source_note text`, `created_at`, `updated_at`; index `(user_id, day)`
    - `manual_workout`: `id uuid pk`, `user_id`, `day date not null`, `name text not null`, `kcal double precision not null`, `minutes integer not null`, `is_estimate boolean not null default false`, `created_at`; index `(user_id, day)`
  - Package scripts: `db:generate` (`drizzle-kit generate`), `db:migrate` (`tsx scripts/migrate.ts`)

`entered_unit` and `entered_value` keep exactly what the owner typed, so a kJ entry shows as typed after an edit (Review Focus 5). `food_log.source` already lists the values later plans need.

- [ ] **Step 1: Install and generate the auth schema**

`pnpm --filter web add drizzle-orm pg @electric-sql/pglite better-auth zod` and `pnpm --filter web add -D drizzle-kit tsx @types/pg`. Create a minimal `src/auth/auth.ts` exporting `createAuth(db)` with `emailAndPassword: { enabled: true, disableSignUp: true }` and the Drizzle adapter (`provider: 'pg'`), then run the Better Auth CLI `generate` command to write `src/db/auth-schema.ts`. Check the current Better Auth docs for the exact CLI invocation.

- [ ] **Step 2: Write the failing test**

```ts
it('applies migrations and enforces one weigh-in per day', async () => {
  const db = await createTestDb();
  const now = new Date();
  const [u] = await db.insert(user).values({ id: 'u1', name: 'Owner', email: 'owner@example.test', emailVerified: true, createdAt: now, updatedAt: now }).returning();
  await db.insert(weighIn).values({ userId: u.id, day: '2026-12-14', weightKg: 90 });
  await expect(db.insert(weighIn).values({ userId: u.id, day: '2026-12-14', weightKg: 89 })).rejects.toThrow();
});

it('defaults the goal to 1 kg and the unit to kcal', async () => {
  const db = await createTestDb();
  const now = new Date();
  await db.insert(user).values({ id: 'u1', name: 'Owner', email: 'owner@example.test', emailVerified: true, createdAt: now, updatedAt: now });
  const [p] = await db.insert(profile).values({ userId: 'u1' }).returning();
  expect(p.goalKgPerWeek).toBe(1);
  expect(p.energyUnit).toBe('kcal');
});
```

- [ ] **Step 3: Run and see it fail**

Run: `pnpm --filter web exec vitest run src/db/schema.test.ts`
Expected: FAIL, tables or `createTestDb` not defined.

- [ ] **Step 4: Write the schema, generate the migration, write the client and harness**

Write `schema.ts`, then run `pnpm --filter web db:generate` and commit the SQL it writes to `drizzle/`. `createTestDb` uses `drizzle-orm/pglite` and its `migrate()` with `migrationsFolder` resolved from the package root. `scripts/migrate.ts` picks the driver the same way `getDb()` does and runs the matching Drizzle migrator. `.env.example` lists `DATABASE_URL=`, `PGLITE_DIR=.data/pglite`, `BETTER_AUTH_SECRET=`, `BETTER_AUTH_URL=http://localhost:3000`, `OWNER_EMAIL=`, `OWNER_PASSWORD=` with a comment that the last two are only read by `create-owner` and never committed.

- [ ] **Step 5: Run and see it pass, then migrate the dev database**

Run: `pnpm --filter web exec vitest run src/db` then `pnpm --filter web db:migrate`
Expected: PASS; the migrate script reports success and `.data/pglite` exists.

- [ ] **Step 6: Commit**

```bash
git add apps/web
git commit -m "feat(db): schema for profile, weigh-ins, weeks, food log and workouts, with PGlite for dev and tests"
```

---

### Task 6: Sign-in for the single owner

**Files:**
- Modify: `apps/web/src/auth/auth.ts`
- Create: `apps/web/src/auth/auth-client.ts`, `apps/web/src/auth/session.ts`, `apps/web/src/auth/create-owner.ts`, `apps/web/src/app/api/auth/[...all]/route.ts`, `apps/web/src/proxy.ts`, `apps/web/src/app/sign-in/page.tsx`, `apps/web/scripts/create-owner.ts`
- Test: `apps/web/src/auth/auth.test.ts`

**Interfaces:**
- Consumes: `Db`, `getDb`, `createTestDb`, auth tables from Task 5.
- Produces:
  - `createAuth(db: Db)` and `auth = createAuth(getDb())`
  - `createOwner(db: Db, email: string, password: string, name: string): Promise<{ userId: string }>` (in `src/auth/create-owner.ts`; refuses with "An account already exists" if any user exists). `scripts/create-owner.ts` is a thin wrapper that reads the env vars and calls it.
  - `requireOwner(): Promise<{ userId: string }>` (server only; reads the session from request headers and calls `redirect('/sign-in')` when there is none)
  - Package script `owner:create` (`tsx scripts/create-owner.ts`, reads `OWNER_EMAIL`, `OWNER_PASSWORD`, optional `OWNER_NAME`)

- [ ] **Step 1: Write the failing tests**

```ts
it('creates the owner, who can then sign in', async () => {
  const db = await createTestDb();
  const auth = createAuth(db);
  await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
  const res = await auth.api.signInEmail({ body: { email: 'owner@example.test', password: 'correct horse battery' } });
  expect(res.user.email).toBe('owner@example.test');
});

it('refuses a second account', async () => {
  const db = await createTestDb();
  await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
  await expect(createOwner(db, 'other@example.test', 'another password 1', 'Other')).rejects.toThrow(/already exists/);
});

it('rejects public sign-up', async () => {
  const db = await createTestDb();
  const auth = createAuth(db);
  await expect(auth.api.signUpEmail({ body: { email: 'x@example.test', password: 'some password 12', name: 'X' } })).rejects.toThrow();
});

it('rejects a wrong password', async () => {
  const db = await createTestDb();
  const auth = createAuth(db);
  await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
  await expect(auth.api.signInEmail({ body: { email: 'owner@example.test', password: 'wrong' } })).rejects.toThrow();
});
```

- [ ] **Step 2: Run and see it fail**

Run: `pnpm --filter web exec vitest run src/auth`
Expected: FAIL, `createOwner` not defined.

- [ ] **Step 3: Implement**

`createOwner` inserts the `user` row and a `credential` `account` row with a password hashed by Better Auth's own password hasher (from `better-auth/crypto`), so sign-in verifies it. Check the current Better Auth docs for the hasher export and the credential account's field names. Route handler uses `toNextJsHandler(auth)`. `proxy.ts` lets `/sign-in`, `/api/auth/*`, `/manifest.webmanifest`, `/sw.js`, `/icons/*`, `/offline` and Next's static paths through, and redirects any other request without a Better Auth session cookie to `/sign-in`; real session checks happen in `requireOwner()`. The sign-in page is one form (email, password, "Sign in") using the auth client, then goes to `/today`. Wrong credentials show "That email and password don't match." Passkeys (the spec's "if simple") are left for a later plan.

- [ ] **Step 4: Run and see it pass**

Run: `pnpm --filter web exec vitest run src/auth`
Expected: PASS, 4 tests.

- [ ] **Step 5: Manual check, then commit**

Copy `.env.example` to `.env.local`, generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`, set a local test owner, run `pnpm --filter web owner:create` and `pnpm dev`. Open `http://localhost:3000/today`: it redirects to `/sign-in`; signing in reaches `/today` (a 404 is fine until Task 8).

```bash
git add apps/web
git commit -m "feat(auth): single-owner sign-in with Better Auth, no public sign-up"
```

---

### Task 7: Server data functions

**Files:**
- Create: `apps/web/src/server/profile.ts`, `weigh-ins.ts`, `food-log.ts`, `workouts.ts`, `week.ts`
- Test: `apps/web/src/server/profile.test.ts`, `weigh-ins.test.ts`, `food-log.test.ts`, `workouts.test.ts`, `week.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 5.
- Produces (every function takes `db: Db, userId: string` first; every write validates with zod and throws a `ValidationError` carrying field messages):
  - `class ValidationError extends Error { fields: Record<string, string> }` (in `profile.ts`, re-exported by the others)
  - `getProfile(db, userId): Promise<ProfileRow>` (creates the default row on first read)
  - `saveProfile(db, userId, input: { sex; birthDate; heightCm; startWeightKg; goalKgPerWeek; ownerFloorKcal: number | null; proteinG: number | null; fatG: number | null; carbsG: number | null; energyUnit }, now: Date): Promise<{ goalWarning: boolean }>`
  - `upsertWeighIn(db, userId, day: Day, weightKg: number)`, `deleteWeighIn(db, userId, id: string)`, `listWeighIns(db, userId, fromDay: Day, toDay: Day): Promise<(WeighIn & { id: string })[]>`
  - `addFoodEntry(db, userId, input: { name: string; value: number; unit: EnergyUnit; proteinG?: number; carbsG?: number; fatG?: number; day?: Day }, now: Date): Promise<{ id: string; day: Day }>`
  - `updateFoodEntry(db, userId, id, input: same as add but all fields required except macros)`, `deleteFoodEntry(db, userId, id)`, `listFood(db, userId, day: Day)`
  - `addWorkout(db, userId, input: { name: string; kcal: number; minutes: number; day?: Day }, now: Date)`, `updateWorkout`, `deleteWorkout`, `listWorkouts(db, userId, day: Day)`
  - `loadWeekForecast(db, userId, weekStart: Day, now: Date): Promise<{ status: 'incomplete'; missing: ('sex' | 'birthDate' | 'heightCm' | 'weight')[] } | { status: 'ok'; forecast: WeekForecast; bmrKcal: number; macros: { proteinG: number; fatG: number; carbsG: number }; energyUnit: EnergyUnit; carryNote: string | null }>`
  - `carryShortfall(db, userId, weekStart: Day, now: Date): Promise<{ carried: number; dropped: number }>` (writes `carry_in_kcal = carryable` on the next week's `plan_week`, overwriting any earlier value so it is idempotent; when `dropped > 0`, writes the next week's `carry_note` as "R kcal from an earlier week could not be carried again and was dropped." with the number formatted)

Validation limits (reject outside them): weight 30 to 300 kg; height 100 to 250 cm; age on `now` 16 to 100; goal per `checkGoal`; owner floor null or at least `minOwnerFloor(sex, bmr)` and at most 4,000; macros null or 0 to 1,000 g; food value greater than 0 and at most 10,000 kcal (or the kJ equivalent); macros 0 to 1,000 g; workout kcal 0 to 5,000, minutes 1 to 1,440; any `day` no more than 7 days in the future.

`loadWeekForecast` builds the `WeekInput`: weight from `currentWeight(weigh-ins up to the week's end, profile.startWeightKg)`, age from `ageOn(birthDate, weekStart)`, `baselineKcal = baselineBurn(bmr)`, `floorKcal = safetyFloor(...)`, carry-in from `plan_week` (0 when absent), food from `food_log`, exercise from `manual_workout` as `{ kcal, hours: minutes / 60 }`, `planned: []` (plan 3 fills this). Macros: the profile's values where set, else `defaultMacros(weight, forecast.dailyTarget.intake)`.

- [ ] **Step 1: Write the failing tests**

One `describe` per file, each starting from `createTestDb()` and a user created with `createOwner`. The cases that must exist, with these exact assertions:

```ts
// profile.test.ts
it('creates a default profile on first read', ...);                       // goalKgPerWeek 1, energyUnit 'kcal', sex null
it('saves a full profile and warns above 1% of body weight', ...);       // 90 kg, goal 1.0 -> { goalWarning: true }
it('rejects a goal of 1.2 kg', ...);                                      // ValidationError, fields.goalKgPerWeek
it('rejects an owner floor below the computed floor', ...);              // male 90/180/35 (BMR 1855), floor 1600 -> fields.ownerFloorKcal

// weigh-ins.test.ts
it('replaces the weigh-in for the same day', ...);                        // two upserts on one day -> one row, latest weight
it('rejects 25 kg', ...);

// food-log.test.ts
it('defaults the day to the previous day at 01:00 on a Monday', async () => {
  const { day } = await addFoodEntry(db, userId, { name: 'Toast', value: 300, unit: 'kcal' }, new Date('2026-12-13T23:00:00Z'));
  expect(day).toBe('2026-12-13');
});
it('kJ round trip', async () => {
  const { id } = await addFoodEntry(db, userId, { name: 'Yoghurt', value: 1250, unit: 'kj' }, now);
  const [row] = await listFood(db, userId, logDayFor(now));
  expect(row.kcal).toBeCloseTo(298.757, 2);
  expect(row.enteredValue).toBe(1250);
  await updateFoodEntry(db, userId, id, { name: 'Yoghurt', value: 1250, unit: 'kj', day: row.day });
  const [again] = await listFood(db, userId, row.day);
  expect(again.enteredValue).toBe(1250);
  expect(again.kcal).toBeCloseTo(298.757, 2);
});
it('rejects 0 kcal and 10,001 kcal', ...);
it('will not touch another user\'s entry', ...);                           // delete with a foreign id affects 0 rows and throws NotFound

// workouts.test.ts
it('adds, edits and deletes a workout', ...);
it('rejects 0 minutes', ...);

// week.test.ts
it('reports missing profile fields', async () => {
  const r = await loadWeekForecast(db, userId, '2026-12-14', new Date('2026-12-16T13:00:00Z'));
  expect(r).toEqual({ status: 'incomplete', missing: ['sex', 'birthDate', 'heightCm', 'weight'] });
});
it('builds a forecast from stored data', async () => {
  // profile male, born 1990-12-15, 180 cm, start weight 95; weigh-in 90 kg on 2026-12-14; goal 1.0
  // food 2,000 kcal on Monday; 60-minute workout of 600 kcal on Monday; now Wed 15:00
  const r = await loadWeekForecast(db, userId, '2026-12-14', new Date('2026-12-16T13:00:00Z'));
  if (r.status !== 'ok') throw new Error('expected ok');
  expect(r.bmrKcal).toBe(1855);                                        // uses the 90 kg weigh-in, age 35
  expect(r.forecast.days[0].burn).toBeCloseTo(2226 + 600 - 2226 / 24, 4);
  expect(r.forecast.dailyTarget).toEqual({ intake: 1855, floorBinds: true });
});
it('carries a shortfall once and is idempotent', async () => {
  // set up a week whose forecast has shortfall > 0 and carry_in 0
  const first = await carryShortfall(db, userId, '2026-12-14', now);
  const second = await carryShortfall(db, userId, '2026-12-14', now);
  expect(second).toEqual(first);
  // next week's plan_week.carry_in_kcal equals first.carried
});
```

Fill the bodies marked `...` with the setup and assertions their comments describe.

- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter web exec vitest run src/server`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the five modules**

Every query filters by `userId`. Updates and deletes that match no row throw `NotFoundError` (exported from `profile.ts`).

- [ ] **Step 4: Run and see them pass**

Run: `pnpm test`
Expected: PASS, all suites.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server
git commit -m "feat(server): profile, weigh-ins, food log, workouts and week forecast loader"
```

---

### Task 8: App shell and Settings

**Files:**
- Create: `apps/web/src/app/(app)/layout.tsx`, `apps/web/src/components/bottom-tabs.tsx`, `apps/web/src/app/(app)/settings/page.tsx`, `apps/web/src/app/(app)/settings/actions.ts`, `apps/web/playwright.config.ts`, `apps/web/e2e/global-setup.ts`, `apps/web/e2e/settings.spec.ts`
- Modify: `apps/web/src/app/page.tsx` (redirect to `/today`), `apps/web/src/app/layout.tsx` (`lang="en-ZA"`, viewport `width=device-width, initial-scale=1, viewport-fit=cover`, theme colour)

**Interfaces:**
- Consumes: `requireOwner` (Task 6), `getProfile`, `saveProfile`, `ValidationError` (Task 7).
- Produces: the `(app)` layout every later screen renders inside; `BottomTabs({ active: 'today' | 'progress' })` (plans 2 to 4 add `week`, `shop`, `meals`); the e2e harness (`pnpm --filter web e2e`).

Layout: content area above a fixed bottom tab bar with Today and Progress (tabs for unbuilt screens are left out until their plan). A gear link to Settings sits at the top right of Today. Touch targets at least 44 px.

Settings form fields and copy:
- Profile: Sex (Male / Female), Date of birth, Height (cm), Starting weight (kg).
- Goal: "Weekly fat-loss goal (kg)", a number from 0.25 to 1.0 in steps of 0.05. When `goalWarning` is true, show: "That is more than 1% of your body weight a week. It may cost muscle; consider a smaller goal."
- Targets: "Protein (g)", "Fat (g)", "Carbs (g)", each blank for the default, with the default shown as placeholder text. "Minimum daily intake (kcal)" blank for the default, showing the computed floor as placeholder, with the note "You can raise this, not lower it."
- Units: "Show energy in" kcal / kJ.
- Save button "Save". Field errors appear under their field from `ValidationError.fields`.

E2E harness: `playwright.config.ts` starts `pnpm dev` with `PGLITE_DIR=.data/e2e` on port 3100. `global-setup.ts` deletes `.data/e2e`, runs the migrate script and `createOwner` with a fixed test account, and saves a signed-in storage state. Chromium only, viewport 390×844.

- [ ] **Step 1: Write the failing e2e test**

`settings.spec.ts`:
- signed out, visiting `/today` lands on `/sign-in`;
- signed in, fill the profile (male, 1990-12-15, 180, 90), set the goal to 1.0, save: the 1% warning appears;
- set the minimum intake to 1000, save: the error under that field mentions the minimum;
- reload: saved values persist.

- [ ] **Step 2: Run and see it fail**

Run: `pnpm --filter web exec playwright install chromium` then `pnpm --filter web e2e e2e/settings.spec.ts`
Expected: FAIL, no Settings page.

- [ ] **Step 3: Implement the layout, tabs, Settings page and its server action**

The server action calls `requireOwner()`, parses the form data, calls `saveProfile`, catches `ValidationError` and returns the field errors through `useActionState`.

- [ ] **Step 4: Run and see it pass**

Run: `pnpm --filter web e2e e2e/settings.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(ui): app shell, bottom tabs and Settings with goal warning and floor rule"
```

---

### Task 9: Today and Progress

**Files:**
- Create: `apps/web/src/app/(app)/today/page.tsx`, `today/actions.ts`, `apps/web/src/app/(app)/progress/page.tsx`, `progress/actions.ts`, `apps/web/src/components/forecast-strip.tsx`, `energy-text.tsx`, `entry-forms.tsx`
- Test: `apps/web/e2e/today.spec.ts`, `apps/web/e2e/progress.spec.ts`, `apps/web/src/components/forecast-strip.test.ts`

**Interfaces:**
- Consumes: `loadWeekForecast`, `carryShortfall`, food, workout and weigh-in functions (Task 7); `formatEnergy` (Task 3); `logDayFor`, `weekStartOf` (Task 2).
- Produces: `forecastStripLines(f: WeekForecast, unit: EnergyUnit, todayIndex: number): { label: string; text: string }[]` (pure, in `forecast-strip.tsx`, so it is unit-tested); `<ForecastStrip>` renders it. Plan 3 reuses the strip on the Week screen.

**Strip copy** (spec 7.2; strip figures rounded to 10, signs shown as a hyphen-minus for deficits):

```
This week   target -7,700 kcal      Day 4 of 7
So far      -3,900  (pace -4,400)   500 behind
To finish   -1,270 a day for 3 days   (eat about 1,780 kcal a day)
```

- "500 ahead" when `gap < 0`, "on pace" when `|gap| < 50`.
- "for 3 days" uses `remainingDays` rounded to the nearest half day ("for 2.5 days").
- When `floorBinds`: the third line becomes "To finish   eat 1,900 kcal a day (your minimum). That leaves 350 kcal short this week." with a button "Carry 350 into next week" on Progress only.
- When `perDayNeeded` is null and the week is current: "To finish   The week closes tonight." For a past week the third line is "Final   -7,250 of -7,700" (`soFar` of `targetDeficit`).

**Today:** profile gate first. If `loadWeekForecast` returns `incomplete`, show "Finish your profile so LifeOS can work out your burn." with a link to Settings, and nothing else. Otherwise:
- the balance card: Eaten, Burnt (baseline × fraction + net exercise), Remaining (`dailyTarget.intake - eaten`);
- the strip;
- day flags as a note when the week has any: "2 days have no food logged and are counted at your target." / "1 day has meals you haven't confirmed.";
- "Add food": name, energy (in the profile's unit), optional protein, carbs, fat, a day picker defaulting to `logDayFor(now)`;
- "Add workout": name, kcal, minutes, day;
- today's food and workouts, each with Edit and Delete.

**Progress:** the same profile gate as Today; the strip for this week; the same day-flag note as Today; a weigh-in form (day, kg); a list of the last 30 days' weigh-ins with the 7-day average beside each; a simple SVG line of the 7-day average over those 30 days (no chart library); the last 4 weeks, each showing "Final" and "Target"; the carry button; and the week's `carryNote` when present.

- [ ] **Step 1: Write the failing tests**

`forecast-strip.test.ts` asserts the three lines for the spec example forecast (reuse the Task 4 input), the floor-binds variant, the "closes tonight" variant and the kJ variant ("target -32,220 kJ").

`today.spec.ts`: with an incomplete profile, Today shows the profile prompt; after completing it in Settings, add food "Oats" 350 kcal and a workout "Run" 500 kcal 45 min; the balance card shows Eaten 350 and a Burnt figure; edit the food to 400 and the card shows 400; delete it and it is gone.

`progress.spec.ts`: add weigh-ins for three days; the list shows their 7-day averages; the strip is visible.

- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter web exec vitest run src/components` and `pnpm --filter web e2e e2e/today.spec.ts e2e/progress.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the strip helper and component, both pages and their server actions**

Server actions call `requireOwner()`, then the Task 7 function, then `revalidatePath`. Pages compute `now = new Date()` on the server.

- [ ] **Step 4: Run and see them pass**

Run: `pnpm test` and `pnpm --filter web e2e`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(ui): Today balance and entries, Progress with weigh-in trend and carry-over"
```

---

### Task 10: Installable PWA with offline reading

**Files:**
- Create: `apps/web/src/app/manifest.ts`, `apps/web/public/sw.js`, `apps/web/public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `apps/web/src/components/sw-register.tsx`, `apps/web/src/app/offline/page.tsx`
- Modify: `apps/web/src/app/layout.tsx` (render `<SwRegister />`, link the apple touch icon)
- Test: `apps/web/e2e/pwa.spec.ts`

**Interfaces:**
- Produces: a service worker plan 3 extends with the offline action queue (confirm, skip, tick). Its cache name is `lifeos-v1`; bump the suffix whenever caching rules change.

Manifest: `name: 'LifeOS'`, `short_name: 'LifeOS'`, `start_url: '/today'`, `display: 'standalone'`, `background_color` and `theme_color` matching the app, the three icons (one with `purpose: 'maskable'`). Icons: a plain monogram, generated once with a small script or drawn by hand; commit the PNGs.

`sw.js` rules, hand-written with no library:
- `/_next/static/*` and `/icons/*`: cache first.
- Navigations to `/today` and `/progress`: network first, falling back to the last cached copy, then to `/offline`.
- Everything else, including server actions and `/api/*`: network only.
- On install, precache `/offline`. On activate, delete caches whose name is not `lifeos-v1`.

`/offline` says: "You're offline. Today and Progress show what was last loaded; changes need a connection."

Register the worker only in production builds (`process.env.NODE_ENV === 'production'`).

- [ ] **Step 1: Write the failing e2e test**

`pwa.spec.ts`, run against `pnpm build && pnpm start` (add a second Playwright project `pwa` with that web server on port 3200 and its own `PGLITE_DIR=.data/e2e-pwa`): the manifest returns 200 with `display: 'standalone'`; after visiting `/today` while online and waiting for `navigator.serviceWorker.ready`, setting the context offline and reloading `/today` still shows the balance card; visiting `/settings` offline shows the offline page.

- [ ] **Step 2: Run and see it fail**

Run: `pnpm --filter web e2e --project pwa`
Expected: FAIL, manifest 404.

- [ ] **Step 3: Implement the manifest, icons, worker, registration and offline page**

- [ ] **Step 4: Run and see it pass**

Run: `pnpm --filter web e2e --project pwa`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(pwa): manifest, icons and service worker with offline Today and Progress"
```

---

### Task 11: GitHub, Neon and Vercel (owner checkpoints)

Every step that creates an outside account resource or publishes code needs the owner's go-ahead at that moment. Ask before each one; do not batch them.

**Files:**
- Modify: `README.md` (deploy section), `apps/web/.env.example` if anything changed
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: a private GitHub repository with `main`; CI running `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm build`; a Vercel project with root directory `apps/web`; Neon Postgres attached through the Vercel Marketplace with `DATABASE_URL` in all environments; production URL.

- [ ] **Step 1: CI workflow**

`ci.yml` on push and pull request: Node 22, pnpm 11 via `pnpm/action-setup`, install, `pnpm test`, `pnpm build` (build with a dummy `BETTER_AUTH_SECRET`). Commit it.

- [ ] **Step 2: Owner checkpoint: GitHub repository**

Ask the owner to either create an empty private repository named `lifeos` on github.com, or approve installing the GitHub CLI (`winget install GitHub.cli`) and running `gh auth login` and `gh repo create lifeos --private --source . --push`. Then push `main`.
Expected: the repository is private and CI goes green on the first push.

- [ ] **Step 3: Owner checkpoint: Vercel project and Neon**

With approval: `npm i -g vercel@latest`; from the repository root `vercel link` (new project, root directory `apps/web`); `vercel integration add neon` and attach it to the project; `vercel env pull apps/web/.env.local`. Add `BETTER_AUTH_SECRET` (new random value) and `BETTER_AUTH_URL` (the production URL) with `vercel env add` for Production and Preview.

- [ ] **Step 4: Migrate Neon and create the owner**

Run: `pnpm --filter web db:migrate` with the pulled `DATABASE_URL`, then `pnpm --filter web owner:create` with `OWNER_EMAIL` and `OWNER_PASSWORD` set only in the shell for that command (the owner types them; they are not saved to any file).
Expected: migrations applied on Neon; "Owner created".

- [ ] **Step 5: Owner checkpoint: deploy**

With approval: connect the GitHub repository to the Vercel project so `main` deploys to production, then push.
Expected: the deployment succeeds; signing in at the production URL on the owner's phone works; "Add to Home Screen" installs LifeOS and it opens standalone at Today.

- [ ] **Step 6: Commit**

```bash
git add README.md .github apps/web/.env.example
git commit -m "chore: CI and deploy notes for GitHub, Vercel and Neon"
```
