# One consistent "today" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Today, Week, Progress and Eating out tell one story: the day counts at least its goal intake until it ends, a short past day counts at the minimum and is flagged, one "left to eat" figure everywhere, and no minus signs on deficits.

**Architecture:** The rules live in `computeWeekForecast` (`src/domain/forecast.ts`), which gains the goal intake, each day's committed food and a `below-minimum` flag, and a new `dayOutlook` replacing `todayDeficit`. All wording lives in `src/components/forecast-strip-lines.ts`, which drops `signedDeficit` and `deficitParts` for positive-figure helpers and a `dayHeadline`. Screens only read those.

**Tech Stack:** Next.js 16.5, React 19.3, Tailwind, TypeScript strict, Vitest, Playwright with `LIFEOS_FAKE_AI=1`, pnpm.

**Spec:** docs/superpowers/specs/2026-12-18-lifeos-one-today-design.md

## Global Constraints

- Work in the worktree `.worktrees/ux-audit`, branch renamed to `one-today` (Task 0). Other sessions use the main folder.
- All commands run from `apps/web`. Unit: `pnpm vitest run <file>`. Type check: `pnpm exec next typegen && pnpm exec tsc --noEmit`. Lint: `pnpm lint`. E2E: `pnpm exec playwright test <spec> e2e/profile-gate.spec.ts`.
- Terms (spec 3): B baseline, E net exercise for the day, T = (goal + carry-in) ÷ 7, I = B − T (goal intake, never capped), M = minimum intake (the floor), L = food logged, P = live planned meals (not skipped; confirmed ones are already in L), C = L + P.
- Today: projected deficit D = B + E − max(C, I); room R = I − C; workouts never change R.
- Past day: counts at C when C ≥ M; otherwise at max(I, M) with the `below-minimum` flag (an empty day included).
- Future days and today's share of the week projection: max(C, max(I, M)).
- "So far", pace, To finish, the minimum, the shortfall and the carry offer keep their current logic; only past-day intake feeds them differently.
- Settings' suggested macros stay on the capped intake (`dailyTarget.intake`). Do not change them.
- Every deficit is shown as a positive figure with the word "deficit" or a label saying so. A surplus is "over" (week day cells may show "+200" in the coral colour, with an accessible label "200 over"). No minus sign anywhere in these screens.
- Figures are rounded to 10 in the owner's unit (kcal or kJ); comparisons (ahead, on, short, over) use the rounded figures. A kJ owner never sees kcal.
- Copy: South African English, no em or en dashes in copy or comments, thousands with a comma. Exact copy is in each task; use it verbatim.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A kJ owner: ahead, on and short are decided on the kJ figures shown, so the detail always agrees with the headline and target (554 against 550 kcal reads 2,320 against 2,300 kJ, "20 ahead") (Task 2 test).
2. 00:00 to 04:00: the log day is still yesterday, and `dayOutlook` must count every live planned meal, snacks included, for that day (Task 1 test).
3. A past day whose only planned meals were skipped has C = 0: it counts at max(I, M) and is flagged, and Progress's past week says "No food logged" only when all seven days have C = 0 (Task 1 and Task 2 tests).
4. A carry-in raises T, which lowers I and widens the guard gap M − I (Task 1 test).
5. A feast: C far above I. R is negative, the room line says "Nothing left to eat without going short", and the headline is short or "No deficit today", never ahead (Task 2 test).

---

### Task 0: Workspace

- [ ] **Step 1:** From `.worktrees/ux-audit`: `git branch -m ux-audit one-today`. Delete the untracked audit leftovers `apps/web/audit/` and `apps/web/.next-audit/` (they are throwaway screenshots scripts and a dev build; never commit them). `git status --short` must be clean.
- [ ] **Step 2:** `git merge main` if main has moved (a merge commit is fine). Baseline: `pnpm vitest run` passes.

### Task 1: The forecast rules

**Files:**
- Modify: `apps/web/src/domain/forecast.ts`
- Test: `apps/web/src/domain/forecast.test.ts`
- Modify (callers only, to keep the build green, see Step 4): `apps/web/src/app/(app)/today/page.tsx`, `apps/web/src/components/forecast-strip-lines.ts`

**Interfaces:**
- Produces, on `WeekForecast`: `baselineKcal: number` (B), `minimumKcal: number` (M), `goalIntake: number` (I = B − targetDeficit ÷ 7). `dailyTarget` stays as it is (still used by Settings' macros and the To finish logic).
- Produces, on `DayResult`: `committed: number` (C: food plus live planned, every slot, whatever the time). `DayFlag` becomes `'unconfirmed' | 'below-minimum'` (`'neutral'` is gone). `intake` keeps its meaning: today, food plus planned meals whose slot time has passed (Eaten on Today); past and future days, the counted intake.
- Produces: `type DayOutlook = { target: number; deficit: number; room: number; goalIntake: number; guardGap: number | null; exercise: number }` and `dayOutlook(f: WeekForecast, dayIndex: number): DayOutlook` where target = T, deficit = D, room = R, goalIntake = I, guardGap = M − I when I < M else null, exercise = E (`fullBurn − baselineKcal`). Replaces `todayDeficit`, which is deleted.

- [ ] **Step 1: Write the failing tests** in `forecast.test.ts` (the `week()` helper has B 3050, goal 7700 so T 1100, I 1950, M 1600; use `floorKcal: 2200` for I < M). Replace the `todayDeficit` describe with `dayOutlook`; keep every other test, updating `'neutral'` to `'below-minimum'` where the meaning still holds.

```ts
describe('computeWeekForecast: one model of today', () => {
  it('never improves the projection when food is logged or planned today', () => {
    const now = new Date('2026-12-16T08:00:00Z'); // Wednesday, 10:00 local
    const before = computeWeekForecast(week({ now })).projected;
    const small = computeWeekForecast(week({ now, food: { '2026-12-16': [500] } })).projected;
    const big = computeWeekForecast(week({ now, food: { '2026-12-16': [2500] } })).projected;
    expect(small).toBeCloseTo(before, 6);
    expect(big).toBeLessThan(before);
  });
  it('projects a future day with a small plan at the target intake, not at the plan', () => {
    const f = computeWeekForecast(week({ planned: { '2026-12-18': [['dinner', 800]] } }));
    const empty = computeWeekForecast(week());
    expect(f.projected).toBeCloseTo(empty.projected, 6);
  });
  it('counts a past day under the minimum at max(goal intake, minimum) and flags it', () => {
    const now = new Date('2026-12-16T08:00:00Z');
    const f = computeWeekForecast(week({ now, food: { '2026-12-14': [569] } }));
    expect(f.days[0].committed).toBe(569);
    expect(f.days[0].intake).toBe(1950);
    expect(f.days[0].flags).toContain('below-minimum');
    const g = computeWeekForecast(week({ now, floorKcal: 2200, food: { '2026-12-14': [569] } }));
    expect(g.days[0].intake).toBe(2200);
  });
  it('counts an empty past day the same way as a short one', () => {
    const now = new Date('2026-12-16T08:00:00Z');
    const f = computeWeekForecast(week({ now, floorKcal: 2200 }));
    expect(f.days[0].intake).toBe(2200);
    expect(f.days[0].committed).toBe(0);
    expect(f.days[0].flags).toEqual(['below-minimum']);
  });
  it('counts a past day at or above the minimum as logged, unflagged', () => {
    const now = new Date('2026-12-16T08:00:00Z');
    const f = computeWeekForecast(week({ now, food: { '2026-12-14': [1700] } }));
    expect(f.days[0].intake).toBe(1700);
    expect(f.days[0].flags).toEqual([]);
  });
  it('exposes the goal intake, uncapped, and moves it with a carry-in', () => {
    expect(computeWeekForecast(week({ floorKcal: 2200 })).goalIntake).toBeCloseTo(1950, 6);
    expect(computeWeekForecast(week({ carryInKcal: 700 })).goalIntake).toBeCloseTo(1850, 6);
  });
});

describe('dayOutlook', () => {
  const now = new Date('2026-12-16T08:00:00Z'); // Wednesday is index 2
  it('is on target with room for the goal intake when nothing is eaten', () => {
    const o = dayOutlook(computeWeekForecast(week({ now })), 2);
    expect(o).toMatchObject({ target: 1100, deficit: 1100, room: 1950, goalIntake: 1950, guardGap: null, exercise: 0 });
  });
  it('lowers the room, not the deficit, until food passes the goal intake', () => {
    const o = dayOutlook(computeWeekForecast(week({ now, food: { '2026-12-16': [500] }, planned: { '2026-12-16': [['dinner', 700]] } })), 2);
    expect(o.room).toBe(750);
    expect(o.deficit).toBe(1100);
    const feast = dayOutlook(computeWeekForecast(week({ now, food: { '2026-12-16': [2450] } })), 2);
    expect(feast.room).toBe(-500);
    expect(feast.deficit).toBe(600);
  });
  it('banks a workout as extra deficit and leaves the room alone', () => {
    const f = computeWeekForecast(week({ now, exercise: { '2026-12-16': [500, 1] } }));
    const o = dayOutlook(f, 2);
    expect(o.exercise).toBeCloseTo(f.days[2].fullBurn - 3050, 6);
    expect(o.deficit).toBeCloseTo(1100 + o.exercise, 6);
    expect(o.room).toBe(1950);
  });
  it('gives the gap to the minimum only when the goal intake is below it, widened by a carry-in', () => {
    expect(dayOutlook(computeWeekForecast(week({ now, floorKcal: 2200 })), 2).guardGap).toBeCloseTo(250, 6);
    expect(dayOutlook(computeWeekForecast(week({ now, floorKcal: 2200, carryInKcal: 700 })), 2).guardGap).toBeCloseTo(350, 6);
  });
  it('counts every live planned meal, snacks included, in the 00:00 to 04:00 window', () => {
    const late = new Date('2026-12-16T23:30:00Z'); // Thursday 01:30 local, still Wednesday's log day
    const o = dayOutlook(computeWeekForecast(week({ now: late, planned: { '2026-12-16': [['snack', 300], ['dinner', 600, 'skipped']] } })), 2);
    expect(o.room).toBe(1650);
  });
});
```

- [ ] **Step 2:** `pnpm vitest run src/domain/forecast.test.ts`. Expected: FAIL (`dayOutlook` not exported, `committed` undefined).
- [ ] **Step 3: Implement** in `forecast.ts`: the new fields and flag, the past-day rule, `max(C, max(I, M))` for today's and future days' share of `projected`, and `dayOutlook`. `soFar` for today is unchanged (time-gated intake, time share of the burn). Update the doc comments to match.
- [ ] **Step 4:** Keep the build green with the smallest caller changes: in `forecast-strip-lines.ts` read `'below-minimum'` where it read `'neutral'` (wording changes come in Task 2); in `today/page.tsx` use `dayOutlook(...)` and pass `toGo = outlook.target - outlook.deficit` where it passed `deficit.toGo` (Task 3 replaces the display). Leave `PastDay`'s `noFood` reading `'below-minimum'` for now.
- [ ] **Step 5:** `pnpm vitest run` (all unit tests), type check and lint pass. Existing tests whose numbers change because of the new rules are updated to the new rule with a one-line comment saying which rule; none is deleted without its replacement.
- [ ] **Step 6: Commit** `feat(forecast): count an unfinished day at its goal intake and a short past day at the minimum`.

### Task 2: The wording

**Files:**
- Modify: `apps/web/src/components/forecast-strip-lines.ts`, `apps/web/src/components/forecast-strip.tsx`
- Test: `apps/web/src/components/forecast-strip.test.ts`

**Interfaces:**
- Consumes: Task 1's `WeekForecast`, `DayResult`, `dayOutlook`.
- Produces (all exported from `forecast-strip-lines.ts` and re-exported from `forecast-strip.tsx`; `signedDeficit` and `deficitParts` are deleted):
  - `deficitAmount(kcal: number, unit: EnergyUnit): { figure: string; over: boolean }`: the positive figure rounded to 10 in the unit, without unit; `over` when the rounded figure is below zero.
  - `dayHeadline(o: DayOutlook, unit: EnergyUnit): { tone: 'ahead' | 'on' | 'short' | 'over'; headline: string; detail: string; room: string; guard: string | null }`.
  - `pastDayNote(result: DayResult, f: WeekForecast, unit: EnergyUnit): string | null`.
  - `weekDayCells` cells gain `over: boolean`; `value` for a past day is the positive figure, "+N" when over.
  - `dayFlagNotes`, `pastWeekText`, `forecastStripLines`, `projectedLine`, `weekStatus` keep their names and signatures.

- [ ] **Step 1: Write the failing tests** (replace the `deficitParts` describe and the sign expectations; spec example figures: T 550, D 550, R 1,680, M 1,855, I 1,680):

```ts
describe('dayHeadline', () => {
  const o = (deficit: number, room = 1680, guardGap: number | null = null, exercise = 0): DayOutlook =>
    ({ target: 550, deficit, room, goalIntake: 1680, guardGap, exercise });
  it('reads on target in the morning', () => {
    expect(dayHeadline(o(550), 'kcal')).toEqual({
      tone: 'on',
      headline: '550 kcal deficit today',
      detail: 'Target 550 · on target',
      room: '1,680 kcal left to eat and stay on target',
      guard: null,
    });
  });
  it('reads ahead, short and over', () => {
    expect(dayHeadline(o(1050), 'kcal')).toMatchObject({ tone: 'ahead', headline: '1,050 kcal deficit today', detail: 'Target 550 · 500 ahead' });
    expect(dayHeadline(o(350, 0), 'kcal')).toMatchObject({ tone: 'short', headline: '350 kcal deficit today', detail: 'Target 550 · 200 short', room: 'Nothing left to eat without going short' });
    expect(dayHeadline(o(-200, -750), 'kcal')).toMatchObject({ tone: 'over', headline: 'No deficit today', detail: '200 kcal over your burn · target 550' });
  });
  it('compares in the owner\'s unit after rounding', () => {
    // 554 kcal = 2,317.9 kJ (2,320) against 550 kcal = 2,301.2 kJ (2,300): the detail agrees with the figures shown.
    expect(dayHeadline(o(554), 'kj')).toMatchObject({
      tone: 'ahead',
      headline: '2,320 kJ deficit today',
      detail: 'Target 2,300 · 20 ahead',
      room: '7,030 kJ left to eat and stay on target',
    });
  });
  it('states the gap to the minimum, less any workout, or that the workout covers it', () => {
    expect(dayHeadline(o(550, 1680, 175), 'kcal').guard).toBe('Your minimum is 1,855 kcal, 175 more than your goal allows. A workout burning 175 kcal covers it.');
    expect(dayHeadline(o(650, 1680, 175, 100), 'kcal').guard).toBe('Your minimum is 1,855 kcal, 175 more than your goal allows. A workout burning 80 kcal covers it.');
    expect(dayHeadline(o(750, 1680, 175, 200), 'kcal').guard).toBe('Today’s workout covers the gap to your minimum.');
  });
});
```

The guard's minimum is `goalIntake + guardGap`; the first figure is `guardGap`; the workout figure is `guardGap − exercise`, rounded to 10 (75 shows as 80). When `exercise >= guardGap` the covered sentence replaces it. The spec's "A 175 kcal workout" is reworded to "A workout burning 175 kcal" so the article never depends on the number (the spec left the wording to the builder).

Further tests in the same file:
- `forecastStripLines`/`ForecastStrip`: header text `Target deficit 7,700 kcal`; So far `3,900 deficit` with muted `(pace 4,400)` and ` · 500 behind` or ` · 500 ahead` or ` · on pace`; a surplus so far reads `200 over`; To finish `1,270 deficit a day for 3 days` with `(eat about 1,780 kcal a day)`; the two existing To finish sentences unchanged; Projected `3,880 of 7,700 deficit`, a projected surplus `200 over, against 7,700 deficit`; Final `Final 3,700 of 7,700 deficit`. No rendered text in the strip contains `-` followed by a digit (assert with `/-\d/` on the rendered strip).
- `weekDayCells`: past deficit `1,660`, past surplus `+200` with `over: true`; the cell's aria-label in `ForecastStrip` reads `..., 200 over` for that cell.
- `dayFlagNotes`: `1 day has less than your minimum logged and is counted at it.` / `3 days have less than your minimum logged and are counted at it.` when M > I; `... and is counted at your target.` / `... and are counted at your target.` when I ≥ M; href `/today?day=<first flagged day>`. Unconfirmed note text unchanged, href now `/today?day=<first unconfirmed day>`.
- `pastWeekText`: `Final 3,700 of 7,700 deficit (2 days counted at your minimum)` (or `at your target` when I ≥ M; singular `1 day`); `No food logged` only when every day has `committed` 0.
- `pastDayNote`: flagged with C > 0: `Only 569 kcal logged, so it counts at your minimum (1,855).` (`at your target (1,950)` when I ≥ M); flagged with C = 0: `No food logged, so it counts at your minimum (1,855).`; unflagged with unconfirmed meals: `Includes planned meals you haven’t confirmed.`; otherwise null. In kJ, both figures in kJ.

- [ ] **Step 2:** `pnpm vitest run src/components/forecast-strip.test.ts` fails.
- [ ] **Step 3: Implement** the helpers and update `ForecastStrip` (header, So far, cells with `over` in `text-coral-ink`, aria-label). Remove `signedDeficit` and `deficitParts`; fix their callers (`today/page.tsx` temporarily renders `dayHeadline`'s `headline` where the figure was, Task 3 finishes it).
- [ ] **Step 4:** All unit tests, type check, lint pass.
- [ ] **Step 5: Commit** `feat(forecast): show deficits as positive figures and name days counted at the minimum`.

### Task 3: Today

**Files:**
- Modify: `apps/web/src/app/(app)/today/page.tsx` (`Balance`, `PastDay`)
- Test: `apps/web/e2e/today.spec.ts`, `apps/web/e2e/pwa.spec.ts`

**Interfaces:**
- Consumes: `dayOutlook`, `dayHeadline`, `pastDayNote` from Tasks 1 and 2.

- [ ] **Step 1: Update the e2e tests first** in `today.spec.ts`:
  - The first test: with nothing eaten the Balance region shows `/^[\d,]+ kcal deficit today$/` and `Target 550 · on target`-shaped detail (`/^Target [\d,]+ · on target$/`); logging 350 kcal of food changes the room line (`/^[\d,]+ kcal left to eat and stay on target$/`) and not the headline; a 500 kcal workout raises the headline and leaves the room line unchanged. The burnt line keeps its current text.
  - The past-day test at line 298: `No food logged, so it counts at your minimum (` or `at your target (` per the e2e profile (male, 90 kg, 180 cm, born 1990-12-15, goal 0.5 kg: I is below M, so `minimum`).
  - `pwa.spec.ts` line 35: assert the Balance headline (`/kcal deficit today$/`) in place of `dt "Target deficit"`.
- [ ] **Step 2:** Run `pnpm exec playwright test e2e/today.spec.ts e2e/profile-gate.spec.ts`; the new assertions fail.
- [ ] **Step 3: Implement** `Balance` from `dayHeadline`: the headline as the big line (the figure keeps the current big type and `animate-settle` keyed by the figure; "No deficit today" in the same size), `detail` beneath it, then `room`, then `guard` when not null, then the existing Eaten and Burnt line (drop the "Target deficit" item; the target is in `detail`). Mint text for `ahead` and `on`, coral for `short` and `over`. Remove the "about" prefix. Keep the existing planned-meal notes. `PastDay`: headline `1,660 kcal deficit` (or `200 kcal over` for a surplus), Eaten shows `committed`, Burnt as now, and `pastDayNote` beneath.
- [ ] **Step 4:** Today e2e passes; then run `pnpm exec playwright test` (whole suite) and fix only assertions whose wording this plan changed.
- [ ] **Step 5: Commit** `feat(today): lead with the day's deficit and the room left to eat`.

### Task 4: Week header and Eating out follow the goal intake

**Files:**
- Modify: `apps/web/src/app/(app)/week/page.tsx` (day header), `apps/web/src/app/(app)/eat-out/page.tsx:101`
- Test: `apps/web/e2e/week.spec.ts`, `apps/web/src/domain/eating-out.test.ts` (unchanged logic; add one test that `leftToday` and `mealRoom` take whatever daily figure they are given)

**Interfaces:**
- Consumes: `WeekForecast.goalIntake`, `WeekForecast.minimumKcal`.

- [ ] **Step 1: Tests.** `week.spec.ts:94` becomes `/^[\d,]+( over, against| of) [\d,]+ deficit$/` (match the Task 2 Projected forms). Add to `week.spec.ts`: the day header reads `/^[\d,]+ of [\d,]+ kcal$/` and, for the e2e profile (I below M), a muted line `Your minimum is <M> kcal.` beneath it. Add the eating-out unit test.
- [ ] **Step 2:** They fail.
- [ ] **Step 3: Implement.** Week passes `forecast.goalIntake` as `targetIntake` and `forecast.minimumKcal` when `goalIntake < minimumKcal`; the line is `Your minimum is <EnergyText> .` with the period after the figure, in `text-sm font-semibold text-muted`. Eating out passes `week.forecast.goalIntake` to `loadEatOutDay`.
- [ ] **Step 4:** `pnpm vitest run`, type check, lint, `pnpm exec playwright test` all pass.
- [ ] **Step 5: Commit** `feat(week, eating out): plan and order against the goal intake`.

### Task 5: Spec note and live check

- [ ] **Step 1:** Add a one-line note to `docs/superpowers/specs/2026-12-14-lifeos-design.md` section 7 (forecast) pointing to the 2026-12-18 design for how unfinished and short days count. Commit `docs: point the forecast section at the one-today design`.
- [ ] **Step 2 (owner, after deploy):** on the phone in the morning, Today reads "<T> kcal deficit today · on target" with the room line and the minimum line; logging breakfast lowers the room and leaves the week's Projected the same or lower; Eating out's "left today after this" matches Today's room less the dish.
