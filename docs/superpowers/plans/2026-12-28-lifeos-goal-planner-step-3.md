# Goal planner, step 3: check-ins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the scale, the log and the goal disagree, show one suggestion on Progress and the Goal screen that the owner can accept or leave.

**Architecture:** Two columns on `goal` hold the accepted burn adjustment and the day suggestions may show again. A pure module, `domain/check-in.ts`, turns weigh-ins, counted days and the goal into one finding or none. `server/check-ins.ts` loads what it needs, and works the finding out again before saving an accepted one. Wording and the card are separate from the rules.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-lifeos-goal-planner-design.md`, "Check-ins" and the "Burn adjustment" and "Suggestions hidden until" rows of "The goal". This plan covers build step 3 only.

## Global Constraints

- Work on branch `goal-planner-step-3`. Paths are relative to `apps/web`. Run commands from `apps/web`.
- Nothing about calories, dates or goals changes until the owner accepts.
- Closed weeks keep their result. A new version applies from the current week.
- The minimum never moves with the burn adjustment. A change is at most 300 kcal a day at a time and 500 in all, either way.
- One migration, `0012_check_ins`. It only adds columns, so the version now live keeps working while it deploys.
- 7,700 kcal per kg. Days roll over at 04:00: "today" is always `logDayFor(now)`.
- Every query is scoped by the owner's `user_id`.
- Energy shows in the owner's unit, rounded to 10. Figures in one sentence must add up as shown.
- Copy: South African English, no em or en dashes, plain words. Tap targets at least 44 px (`min-h-11`).
- Never put `DATABASE_URL` in `.env.local`. The repo is public: no personal figures in tests beyond the worked example.
- Run unit tests with `--maxWorkers=4`. Only one e2e run at a time on this computer (port 3100). Do not start lint while an e2e run is starting.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push.

## Where this plan settles the design

These are in the design now, marked "my call, step 3":

1. **A held weight that drifts gets a card.** On Maintain, two weigh-ins in a row more than 3 kg to the same side open the Goal screen. The approved table had no row for this.
2. **Accepting waits 14 days too,** so one change can settle before the next is suggested. Changing the kind of goal ends the wait.
3. **The date suggestion needs the log to agree** that the date will be missed.
4. **The lean-mass suggestion uses all scans since a week into the goal,** not only the last 56 days.
5. **At the 500 kcal limit** the card says the scale and log still disagree, with no button.

And these are smaller:

6. The Goal screen says when the burn has been adjusted, and by how much. The design gives no way to reset it by hand, so there is none.
7. If one of the two balances (with and without unlogged days) shows a gap and the other does not, there is no burn or date suggestion.
8. While a "target reached" or "date passed" suggestion shows, the goal card above it drops its own advice, so nothing is said twice.

## Review Focus

1. A new burn accepted mid-week: this week moves, last week does not, and the same suggestion does not come back when the 14 days are over. (Tasks 1 and 3)
2. The button tapped twice, or on a page left open since yesterday: nothing is saved that the owner did not see. (Task 3)
3. Many missed days: ten in six weeks gives no burn suggestion, and twelve gives the "no full log" line. (Task 2)
4. The goal changed on the Goal screen after a burn was accepted, the same day or later, same kind or not: the adjustment stays. (Task 1)
5. No weigh-ins at all, one only, or all of them deleted after accepting: no card and no error. (Tasks 2 and 3)

## Files

| File | Job |
|---|---|
| `src/db/schema.ts`, `drizzle/0012_check_ins.sql` | the two columns |
| `src/domain/goal.ts` | the two fields on `GoalVersion` |
| `src/server/week.ts` | the adjusted burn; the counted days for a balance |
| `src/server/goals.ts` | the adjusted burn on the Goal screen; carrying both fields to a new version |
| `src/domain/check-in.ts` (new) | every rule and threshold |
| `src/server/check-ins.ts` (new) | load, accept, leave |
| `src/components/check-in-text.ts` (new) | all wording of the card |
| `src/components/check-in-card.tsx` (new), `src/app/(app)/goal/check-in-actions.ts` (new) | the card and its two buttons |
| `src/components/goal-text.ts` | shorter detail while a suggestion shows; the adjusted-burn line |
| `src/app/(app)/progress/page.tsx`, `src/app/(app)/goal/page.tsx`, `goal-form.tsx` | show the card |

---

### Task 1: The burn adjustment on a goal

**Files:**
- Modify: `src/db/schema.ts`, `src/domain/goal.ts`, `src/server/goals.ts`, `src/server/week.ts`
- Create: `drizzle/0012_check_ins.sql` (generated), `src/domain/check-in.ts`
- Test: `src/server/goals.test.ts`, `src/server/week.test.ts`; fixtures in `src/domain/goal.test.ts`, `src/components/goal-text.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // goal.ts, added to GoalVersion
  /** kcal a day added to the estimated burn, or taken off when below zero. Only an accepted suggestion changes it. */
  burnAdjustKcal: number;
  /** The first day a suggestion may show again, or null. */
  hiddenUntil: Day | null;
  // domain/check-in.ts, a new file that holds only this type until Task 2
  /** One day of a logged balance. `automatic`: counted at the burn because nobody said otherwise. */
  export type BalanceDay = { day: Day; deficitKcal: number; fullLog: boolean; automatic: boolean };
  // week.ts
  /** The days from one to another, both included and all gone by, each week at its own weight but every week at this burn adjustment. */
  export async function loadBalanceDays(db: Db, userId: string, from: Day, to: Day, burnAdjustKcal: number, now: Date): Promise<BalanceDay[]>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// goals.test.ts. The two existing toEqual checks on a saved version gain `burnAdjustKcal: 0, hiddenUntil: null`.
describe('the burn adjustment', () => {
  const adjusted = { startDay: '2026-12-26', originDay: '2026-12-26', originWeightKg: 80, targetWeightKg: 72,
    targetDay: '2027-04-10', burnAdjustKcal: -250, hiddenUntil: '2027-01-09' };
  const last = async () => (await listGoals(db, userId)).at(-1);
  beforeEach(async () => { await ready(); await setGoal(db, userId, adjusted); });

  it('moves the burn the Goal screen plans with, and not the minimum', async () => {
    const screen = await loadGoalScreen(db, userId, now);
    if (screen.status !== 'ok') throw new Error('incomplete');
    expect(screen.context.baselineKcal).toBeCloseTo(1856, 6); // 2,106 less 250
    expect(screen.context.minimumKcal).toBe(1755);
  });
  it('stays, with the wait, when the same kind of goal is changed', async () => {
    await save('recommended', 74);
    expect(await last()).toMatchObject({ startDay: '2026-12-27', burnAdjustKcal: -250, hiddenUntil: '2027-01-09' });
  });
  it('stays for another kind of goal, which ends the wait, there and back on one day', async () => {
    await saveKind('maintenance', 80);
    expect(await last()).toMatchObject({ kind: 'maintenance', burnAdjustKcal: -250, hiddenUntil: null });
    await save('recommended', 72);
    expect(await last()).toMatchObject({ kind: 'fat_loss', burnAdjustKcal: -250, hiddenUntil: null });
  });
});

// week.test.ts, `now` is Wednesday 16 Dec, WEEK starts the 14th
it('uses the burn adjustment from the week it starts in, and leaves the week before alone', async () => {
  // profile as the other tests in this file, a 1 kg a week goal from 2000-01-01
  const before = await ok(WEEK), lastWeek = await ok('2026-12-07');
  await setGoal(db, userId, { startDay: '2026-12-16', burnAdjustKcal: -250 });
  const after = await ok(WEEK);
  expect(after.forecast.baselineKcal).toBeCloseTo(before.forecast.baselineKcal - 250, 6);
  expect(after.forecast.minimumKcal).toBe(before.forecast.minimumKcal);
  expect(await ok('2026-12-07')).toEqual(lastWeek);
});
describe('balance days', () => {
  // goal as above; food: 1,900 kcal on 8 Dec, nothing on 9 Dec, 1,900 on 10 Dec, 300 on 11 Dec; 9 Dec rated 'big'
  it('gives each day its deficit and how it was counted, across two weeks', async () => {
    const days = await loadBalanceDays(db, userId, '2026-12-08', '2026-12-14', 0, now);
    expect(days.map((d) => d.day)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    const burn = (await ok('2026-12-07')).forecast.baselineKcal;
    expect(days[0]).toEqual({ day: '2026-12-08', deficitKcal: expect.closeTo(burn - 1900, 6), fullLog: true, automatic: false });
    expect(days[1]).toEqual({ day: '2026-12-09', deficitKcal: expect.closeTo(-500, 6), fullLog: false, automatic: false });
    expect(days[3]).toEqual({ day: '2026-12-11', deficitKcal: expect.closeTo(0, 6), fullLog: false, automatic: true });
  });
  it('uses the adjustment given, whatever each week’s goal has', async () => {
    const [plain] = await loadBalanceDays(db, userId, '2026-12-08', '2026-12-08', 0, now);
    const [less] = await loadBalanceDays(db, userId, '2026-12-08', '2026-12-08', -250, now);
    expect(less.deficitKcal).toBeCloseTo(plain.deficitKcal - 250, 6);
  });
});
```
If the profile in `week.test.ts` has a minimum above 1,900 kcal, raise both 1,900 figures by the same round amount so they count as full logs.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/server/goals.test.ts src/server/week.test.ts --maxWorkers=4`
Expected: FAIL, `burnAdjustKcal` is not a column and `loadBalanceDays` is not exported.

- [ ] **Step 3: Add the columns and generate the migration**

In `schema.ts`, on `goal`: `burnAdjustKcal: integer('burn_adjust_kcal').notNull().default(0)` and `hiddenUntil: date('suggestions_hidden_until', { mode: 'string' })`, each with a one-line comment. Then `npx drizzle-kit generate --name check_ins`.
Expected: `drizzle/0012_check_ins.sql` holds exactly two `ALTER TABLE "goal" ADD COLUMN` lines.

- [ ] **Step 4: Use them**

- `goal.ts`: the two fields. `listGoals` selects them. Fixtures that build a `GoalVersion` gain `burnAdjustKcal: 0, hiddenUntil: null`.
- `week.ts`, `build`: takes an optional `burnAdjustKcal`; the burn is `body.baselineKcal + (burnAdjustKcal ?? goal.burnAdjustKcal)` everywhere the function used `baselineKcal`. The minimum still comes from `loadBody`.
- `week.ts`, `loadBalanceDays`: `build` for each week from `weekStartOf(from)` to `weekStartOf(to)` at once with `Promise.all`, then the days in range. `fullLog` is `rating === 'as_logged'`; `automatic` is `rating === 'normal' && !ratedByOwner`. Returns `[]` if a week is incomplete.
- `goals.ts`: `loadGoalScreen` adds the latest version's adjustment to `context.baselineKcal`. `saveGoal` writes `burnAdjustKcal` from the latest version always, and `hiddenUntil` only when the latest version has the same kind, else null. Both must be in the `set` of the upsert as well.

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run src/server src/domain src/components src/db --maxWorkers=4; npx tsc --noEmit`
Expected: all pass, no type errors.

- [ ] **Step 6: Commit**

`git add -A src drizzle && git commit -m "feat(goal): keep a burn adjustment and a wait for suggestions with each goal"`

---

### Task 2: The rules

**Files:**
- Modify: `src/domain/check-in.ts`, `src/domain/targets.ts` (export `KCAL_PER_KG_FAT`), `src/domain/goal-plan.ts` (export `MAX_HOLD_GAP_KG`)
- Test: `src/domain/check-in.test.ts`

**Interfaces:**
- Consumes: `GoalVersion` with the two new fields; `GoalContext`, `planFatLoss`, `planMuscleGain`, `planMaintenance`; `finishDay`, `lossKgPerWeek`, `paceKgPerWeek`, `withoutDust`; `leanKg`, `WeighIn`; `BalanceDay`.
- Produces:
  ```ts
  /** Starting guesses from the design, in one place. */
  export const CHECK_IN = {
    settleDays: 7, lookBackDays: 56, minWeighIns: 5, minSpanDays: 28, maxAgeDays: 10, maxUnloggedShare: 0.25,
    errorFactor: 1.5, minNoiseKg: 0.6, maxStepKcal: 300, maxAdjustKcal: 500, lateDays: 14,
    leanReadings: 4, leanLossKg: 2, leanShare: 0.4, slowPercent: 0.5, waitDays: 14,
  } as const;
  export type CheckIn =
    | { kind: 'reached'; targetWeightKg: number; canHold: boolean }
    | { kind: 'date_passed'; targetWeightKg: number; targetDay: Day }
    /** loggedKcal and gapKcal are deficits a day; changeKcal is what accepting adds to the burn. */
    | { kind: 'burn'; weeks: number; loggedKcal: number; gapKcal: number; changeKcal: number }
    /** day and paceKg are null when the trend is slower than a goal may be. */
    | { kind: 'late'; weeks: number; targetWeightKg: number; targetDay: Day; day: Day | null; paceKg: number | null }
    | { kind: 'lean'; since: Day; lostKg: number; leanLostKg: number; targetWeightKg: number | null; day: Day | null }
    | { kind: 'drifted'; targetWeightKg: number }
    | { kind: 'burn_limit' }
    | { kind: 'few_logs'; unlogged: number; days: number; scale: 'behind' | 'ahead' | 'moving' };
  /** The days whose balance the weigh-ins can be held against, or null while there are too few weigh-ins. */
  export function balanceWindow(goal: GoalVersion, weighIns: WeighIn[], today: Day): { from: Day; to: Day } | null;
  /** The one thing worth saying now. `weighIns` is every weigh-in, earliest first; `days` fills `balanceWindow`. */
  export function findCheckIn(input: { goal: GoalVersion; weighIns: WeighIn[]; context: GoalContext; days: BalanceDay[] }): CheckIn | null;
  ```

**The sums**, for the weigh-ins `u` inside the window, `t` in days and `w` in kg:
- slope = Σ(t - t̄)(w - w̄) / Σ(t - t̄)², in kg a day. The scale's deficit is `-slope x 7,700`.
- noise = the larger of 0.6 and √(Σ residual² / (n - 2)). A gap counts when it is over `1.5 x noise / √Σ(t - t̄)² x 7,700`.
- gap = logged deficit less the scale's deficit, once over all days and once without the automatic ones. The burn change is `-gap` rounded to 10, held within the step and total limits.
- An arrival day is the last weigh-in's day plus the distance to the target at a daily rate, rounded up; none when the weight moves the wrong way.

**The order**, first match wins; a line marked (note) is kept and returned only if nothing else matches:
1. `hiddenUntil` is after today: null.
2. Not maintenance, with a target: last two weigh-ins at or past it: `reached`. Else target date before today and the weight now not at the target: `date_passed`.
3. With a window and at most 1 day in 4 unlogged:
   - both gaps count and point the same way: `burn`, using the smaller; `burn_limit` (note) if the change comes to 0;
   - neither gap counts, and by the scale and by both logged balances the target is over 14 days late: `late`, with `day` and `paceKg` from `planFatLoss` or `planMuscleGain` for the scale's arrival day, or null if that plan is refused;
   - fat loss: `lean`, from the readings since the window's earliest allowed day with no 56-day limit when the goal has an origin. First two against last two, averaged.
4. With a window and more than 1 day in 4 unlogged: `few_logs` (note) when the scale's deficit is off the goal's own pace by more than the same error. `behind` means less loss on a fat-loss goal, or less gain on a gain.
5. Maintenance, last two weigh-ins both over `MAX_HOLD_GAP_KG` to the same side: `drifted`.

- [ ] **Step 1: Write the failing tests**

```ts
const today = '2027-02-14';
const goal: GoalVersion = { kind: 'fat_loss', startDay: '2026-12-27', originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 72,
  targetDay: '2027-04-11', paceKind: 'percent', paceValue: 0.7, burnAdjustKcal: 0, hiddenUntil: null };
const hold = { kind: 'maintenance', targetWeightKg: 80, targetDay: null, paceKind: 'fixed', paceValue: 0 } as const;
const gain = { kind: 'muscle_gain', targetWeightKg: 82, targetDay: '2027-05-02', paceValue: 0.25, originWeightKg: 79.4 } as const;
/** n weekly weigh-ins from 79.4 kg on a straight line that a daily deficit of `scale` gives. */
const weekly = (n: number, scale: number, from = '2027-01-03'): WeighIn[] =>
  Array.from({ length: n }, (_, i) => ({ day: addDays(from, 7 * i), weightKg: 79.4 - (scale * 7 * i) / 7700 }));
/** n days at a deficit; the first `automatic` of them unlogged at 0, the next `rated` rated by the owner. */
const log = (n: number, deficitKcal: number, automatic = 0, rated = 0): BalanceDay[] => ...
/** findCheckIn with 7 weigh-ins showing 350 and 42 full days logged at 600, unless told otherwise. ctx as in goal-plan.test.ts, at the last weight. */
const find = (over: { goal?: Partial<GoalVersion>; weighIns?: WeighIn[]; days?: BalanceDay[]; scale?: number; logged?: number; today?: Day } = {}) => ...
const lastTwo = (a: number, b: number) => ({ weighIns: [{ day: '2027-02-07', weightKg: a }, { day: today, weightKg: b }], days: [] });

describe('the burn', () => {
  it.each([
    // logged, already adjusted, change
    [600, 0, -250], [100, 0, 250], [750, 0, -300], [600, -400, -100], [540, 0, -190],
  ])('logged %i with %i adjusted changes it by %i', (logged, burnAdjustKcal, changeKcal) => {
    expect(find({ logged, goal: { burnAdjustKcal } })).toMatchObject({ kind: 'burn', weeks: 6, changeKcal,
      loggedKcal: expect.closeTo(logged, 6), gapKcal: expect.closeTo(logged - 350, 6) });
  });
  it('says so at the limit', () => expect(find({ goal: { burnAdjustKcal: -500 } })).toEqual({ kind: 'burn_limit' }));
  it('ignores a gap inside the noise', () => expect(find({ logged: 530 })?.kind).toBe('late'));
  it('works on maintenance too', () => expect(find({ goal: hold, scale: 250, logged: 0 })).toMatchObject({ kind: 'burn', changeKcal: 250 }));
  it('uses the smaller gap when some days are a guess', () =>
    expect(find({ days: log(42, 600, 2) })).toMatchObject({ kind: 'burn', loggedKcal: expect.closeTo(571.43, 2), changeKcal: -220 }));
  it('says nothing when the missed days could explain it', () => expect(find({ days: log(42, 600, 10) })).toBeNull());
  it('counts a rated day as rated in both', () => expect(find({ days: log(42, 600, 0, 10) })).toMatchObject({ changeKcal: -250 }));
});

describe('when it may speak', () => {
  const five = weekly(5, 200, '2027-01-17'); // 28 days
  it('needs five weigh-ins', () =>
    expect(find({ weighIns: [0, 10, 20, 30].map((i) => ({ day: addDays('2027-01-15', i), weightKg: 79.4 - i * 0.03 })) })).toBeNull());
  it('needs 28 days', () => {
    expect(find({ weighIns: [0, 7, 14, 21, 27].map((i) => ({ day: addDays('2027-01-18', i), weightKg: 79.4 - i * 0.01 })) })).toBeNull();
    expect(find({ weighIns: five })).toMatchObject({ kind: 'burn', weeks: 4 });
  });
  it('needs a weigh-in in the last 10 days', () => {
    expect(find({ today: '2027-02-24' })?.kind).toBe('burn');
    expect(find({ today: '2027-02-25' })).toBeNull();
  });
  it('leaves out the first week of the goal', () => {
    expect(find({ weighIns: five, goal: { originDay: '2027-01-10' } })?.kind).toBe('burn');
    expect(find({ weighIns: five, goal: { originDay: '2027-01-11' } })).toBeNull();
  });
  it('needs a full log on 3 days in 4', () => {
    expect(find({ weighIns: five, days: log(28, 600, 0, 7) })?.kind).toBe('burn');
    expect(find({ weighIns: five, days: log(28, 600, 0, 8) })).toEqual({ kind: 'few_logs', unlogged: 8, days: 28, scale: 'behind' });
  });
  it('gives the days to load', () => {
    expect(balanceWindow(goal, weekly(7, 350), today)).toEqual({ from: '2027-01-03', to: '2027-02-13' });
    expect(balanceWindow({ ...goal, originDay: null }, weekly(12, 350, '2026-11-29'), today)).toEqual({ from: '2026-12-20', to: '2027-02-13' });
    expect(balanceWindow(goal, [], today)).toBeNull();
  });
  it('waits until the day it was hidden to', () => {
    expect(find({ goal: { hiddenUntil: '2027-02-15' } })).toBeNull();
    expect(find({ goal: { hiddenUntil: today } })?.kind).toBe('burn');
  });
});

describe('too few full logs', () => {
  it('is quiet when the scale is on plan', () => expect(find({ scale: 600, days: log(42, 600, 0, 12) })).toBeNull());
  it.each([[hold, 350, 'moving'], [gain, 0, 'behind'], [{}, 900, 'ahead']])('says how the scale stands', (g, scale, word) =>
    expect(find({ goal: g, scale, days: log(42, 0, 12) })).toEqual({ kind: 'few_logs', unlogged: 12, days: 42, scale: word }));
});

describe('the target', () => {
  it('is reached after two weigh-ins, either way', () => {
    expect(find(lastTwo(72, 71.8))).toEqual({ kind: 'reached', targetWeightKg: 72, canHold: true });
    expect(find(lastTwo(72.1, 71.8))).toBeNull();
    expect(find(lastTwo(69, 68.9))).toMatchObject({ canHold: false }); // more than 3 kg past
    expect(find({ ...lastTwo(82, 82.1), goal: gain })).toMatchObject({ kind: 'reached', targetWeightKg: 82 });
  });
  it('has a date that can pass', () => {
    expect(find({ ...lastTwo(75, 74), today: '2027-04-11' })).toBeNull();
    expect(find({ ...lastTwo(75, 74), today: '2027-04-12' })).toEqual({ kind: 'date_passed', targetWeightKg: 72, targetDay: '2027-04-11' });
    expect(find({ ...lastTwo(75, 71.9), today: '2027-04-12' })).toBeNull(); // one more weigh-in decides
  });
  it('moves the date when the scale and the log both say late', () => {
    expect(find({ logged: 350 })).toMatchObject({ kind: 'late', weeks: 6, targetDay: '2027-04-11', day: '2027-06-15', paceKg: expect.closeTo(0.31766, 4) });
    expect(find({ scale: 500, logged: 500 })).toMatchObject({ kind: 'late', day: '2027-04-27' }); // 16 days late
    expect(find({ scale: 520, logged: 520 })).toBeNull(); // 12 days late
    expect(find({ scale: -120, logged: -120, goal: gain })).toMatchObject({ kind: 'late', day: '2027-06-19' });
  });
  it('leaves a slow scale alone when the log is on time', () =>
    expect(find({ weighIns: weekly(5, 350, '2027-01-17'), days: log(28, 620), goal: { targetDay: '2027-05-01' } })).toBeNull());
  it('names no date slower than a goal may be, or when moving the wrong way', () => {
    expect(find({ scale: 200, logged: 200 })).toMatchObject({ kind: 'late', day: null, paceKg: null });
    expect(find({ scale: -100, logged: -100 })).toMatchObject({ kind: 'late', day: null });
  });
  it.each([[76.9, 76.8, true], [77, 76.8, false], [83.1, 76.8, false]])('held at 80, %f then %f drifted: %s', (a, b, yes) =>
    expect(find({ ...lastTwo(a, b), goal: hold })).toEqual(yes ? { kind: 'drifted', targetWeightKg: 80 } : null));
});

describe('lean mass', () => {
  /** On plan at 600 a day, with body fat on the first two and last two weigh-ins. */
  const scans = (first: number, last: number) =>
    weekly(7, 600).map((w, i) => ({ ...w, bodyFatPct: i < 2 ? first : i > 4 ? last : null }));
  it('slows down when over 40% of the loss is lean', () => {
    expect(find({ weighIns: scans(20, 19) })).toEqual({ kind: 'lean', since: '2027-01-03', lostKg: expect.closeTo(2.727, 3),
      leanLostKg: expect.closeTo(1.418, 3), targetWeightKg: 72, day: '2027-05-03' });
    expect(find({ weighIns: scans(20, 18) })).toBeNull();
  });
  it('needs four scans and a pace above 0.5%', () => {
    expect(find({ weighIns: scans(20, 19).filter((_, i) => i !== 5), days: log(42, 600) })).toBeNull();
    expect(find({ weighIns: scans(20, 19), goal: { paceValue: 0.5 } })).toBeNull();
  });
  it('has no date without a target', () =>
    expect(find({ weighIns: scans(20, 19), goal: { originDay: null, originWeightKg: null, targetWeightKg: null, targetDay: null, paceKind: 'fixed', paceValue: 1 } }))
      .toMatchObject({ kind: 'lean', targetWeightKg: null, day: null }));
});

it.each([[[]], [[{ day: today, weightKg: 79 }]]])('has nothing to say with %j', (weighIns) =>
  expect(find({ weighIns, days: [] })).toBeNull());
```
Every figure above was worked out with a throwaway script. If one does not match, look for the difference in the sums before changing the test.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/domain/check-in.test.ts`
Expected: FAIL, `findCheckIn` is not exported.

- [ ] **Step 3: Write `check-in.ts`**

Keep one small function per rule (`trend`, `reachedOrPassed`, `burnGap`, `lateDate`, `leanLoss`, `offPlan`, `drifted`) and let `findCheckIn` hold only the order.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/domain --maxWorkers=4; npx tsc --noEmit`
Expected: all pass, no type errors.

- [ ] **Step 5: Commit**

`git add src/domain && git commit -m "feat(goal): work out what a check-in should suggest"`

---

### Task 3: Load, accept, leave

**Files:**
- Create: `src/server/check-ins.ts`
- Test: `src/server/check-ins.test.ts`

**Interfaces:**
- Consumes: `balanceWindow`, `findCheckIn`, `CHECK_IN`; `loadBalanceDays`; `loadGoalScreen`, `saveGoal`; `listWeighIns`.
- Produces:
  ```ts
  /** `key` names exactly what was shown, so a stale page cannot accept something else. */
  export type ShownCheckIn = { checkIn: CheckIn; key: string };
  export async function loadCheckIn(db: Db, userId: string, now: Date): Promise<ShownCheckIn | null>;
  /** Saves what the suggestion with this key offers. Throws `ValidationError` ({ form }) if it is no longer the one to show, or offers nothing to save. */
  export async function acceptCheckIn(db: Db, userId: string, key: string, now: Date): Promise<void>;
  /** Hides suggestions for 14 days, on the goal as it stands. The same check on the key. */
  export async function leaveCheckIn(db: Db, userId: string, key: string, now: Date): Promise<void>;
  ```

- [ ] **Step 1: Write the failing tests**

Set up once: the worked example's profile (starting weight 80), a fat-loss goal from 2026-12-27 as in Task 2, seven weekly weigh-ins from 2027-01-03, `now` = 2027-02-14 12:00 local, and one food entry a day from 3 Jan to 13 Feb. To log a deficit of 600, each entry is that week's `forecast.baselineKcal - 600`, but at 80 kg that is under the minimum of 1,755 and would not count as a full log, so add a workout of `n` kcal over 1 hour to each day and raise the food by its net burn. A helper `logDays(deficit)` does this; assert with `loadBalanceDays` that every day comes out at `deficit` and `fullLog`.

```ts
it('finds the burn, and accepting it moves this week only', async () => {
  const shown = await loadCheckIn(db, userId, now);
  expect(shown?.checkIn).toMatchObject({ kind: 'burn', weeks: 6, changeKcal: -250 });
  const thisWeek = await forecast('2027-02-08'), lastWeek = await forecast('2027-02-01');
  await acceptCheckIn(db, userId, shown!.key, now);
  expect((await listGoals(db, userId)).at(-1)).toEqual({ ...goal, startDay: '2027-02-14', burnAdjustKcal: -250, hiddenUntil: '2027-02-28' });
  expect((await forecast('2027-02-08')).baselineKcal).toBeCloseTo(thisWeek.baselineKcal - 250, 6);
  expect(await forecast('2027-02-01')).toEqual(lastWeek);
});
it('does not suggest the same burn again once the wait is over', async () => {
  await acceptCheckIn(db, userId, (await loadCheckIn(db, userId, now))!.key, now);
  await db.update(goalTable).set({ hiddenUntil: null });
  expect((await loadCheckIn(db, userId, now))?.checkIn.kind).not.toBe('burn');
});
it('saves nothing for a second tap or a page that is out of date', async () => {
  const { key } = (await loadCheckIn(db, userId, now))!;
  await upsertWeighIn(db, userId, '2027-02-14', 77.4, now); // from 77.49: still a burn suggestion, with other figures
  await expect(acceptCheckIn(db, userId, key, now)).rejects.toBeInstanceOf(ValidationError);
  await expect(leaveCheckIn(db, userId, key, now)).rejects.toBeInstanceOf(ValidationError);
  const next = (await loadCheckIn(db, userId, now))!.key;
  await acceptCheckIn(db, userId, next, now);
  await expect(acceptCheckIn(db, userId, next, now)).rejects.toBeInstanceOf(ValidationError);
  expect((await listGoals(db, userId))).toHaveLength(2);
});
it('leaves it for 14 days, without a new version', async () => {
  await leaveCheckIn(db, userId, (await loadCheckIn(db, userId, now))!.key, now);
  expect(await listGoals(db, userId)).toEqual([{ ...goal, hiddenUntil: '2027-02-28' }]);
  expect(await loadCheckIn(db, userId, now)).toBeNull();
});
```
And, one test each, with the state set directly by `setGoal` and `upsertWeighIn`:
- `reached` accepted saves maintenance at 72 kg with a new origin of today and `hiddenUntil: null`, keeping `burnAdjustKcal`.
- `late` accepted (`logDays(350)`) saves `targetDay: '2027-06-15'`, `paceKind: 'fixed'`, `paceValue` close to 0.31766, the same origin, and `hiddenUntil: '2027-02-28'`.
- `lean` accepted saves `paceKind: 'percent'`, `paceValue: 0.5`, `targetDay: '2027-05-03'`, the same origin; and on a goal with no target it leaves `targetDay` null.
- `date_passed` cannot be accepted (`ValidationError`, nothing saved) but can be left.
- `few_logs` can be neither accepted nor left.
- Another account sees null and a borrowed key changes nothing for either account.
- No weigh-ins, and all weigh-ins deleted after accepting: `loadCheckIn` gives null. An incomplete profile or no goal: null.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/server/check-ins.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Write `check-ins.ts`**

- The goal is the latest version, and the context is `loadGoalScreen`'s. Return null before loading any days when the goal is hidden. With no window, pass `days: []`.
- `key` is `JSON.stringify(checkIn)`.
- `reached` with `canHold` goes through `saveGoal`. `burn`, `late` with a day, and `lean` write the latest version again with `startDay` today, the changed fields and `hiddenUntil` in 14 days, as one upsert on (user, start day). Everything else is refused.
- Message for a key that no longer matches: "This suggestion has changed since you opened the page. Look at it again."

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/server --maxWorkers=4; npx tsc --noEmit`
Expected: all pass, no type errors.

- [ ] **Step 5: Commit**

`git add src/server && git commit -m "feat(goal): accept or leave a check-in"`

---

### Task 4: Wording

**Files:**
- Create: `src/components/check-in-text.ts`
- Modify: `src/components/goal-text.ts`
- Test: `src/components/check-in-text.test.ts`, `src/components/goal-text.test.ts`

**Interfaces:**
- Produces:
  ```ts
  /** action: a button that saves, a link to the Goal screen, or nothing to press. */
  export type CheckInText = { title: string; text: string; action: 'accept' | 'goal' | 'none' };
  export function checkInText(c: CheckIn, unit: EnergyUnit): CheckInText;
  // goal-text.ts
  export function goalCardText(goal, weighIns, weightKg, today, suggested?: CheckIn['kind'] | null): GoalCardText;
  export function burnAdjustNote(burnAdjustKcal: number, unit: EnergyUnit): string | null;
  ```

- [ ] **Step 1: Write the failing tests**, one per row, exact text:

| Finding | Title | Text | Action |
|---|---|---|---|
| reached, can hold | You have reached 72 kg | Your last two weigh-ins are both there. Change your goal to Maintain and hold 72 kg? | accept |
| reached, cannot | You have reached 72 kg | Your last two weigh-ins are well past it. Choose what you want to do next. | goal |
| date_passed | Your target date has passed | You were aiming for 72 kg by 11 Apr 2027. Set a new date or target. | goal |
| burn, logged 600, gap 250, change -250 | Your burn looks lower than estimated | Over 6 weeks you logged a 600 kcal daily deficit, but the scale shows about 350 kcal. Lower your estimated burn by 250 kcal a day? | accept |
| burn, logged 100, gap -250, change 250 | Your burn looks higher than estimated | Over 6 weeks you logged a 100 kcal daily deficit, but the scale shows about 350 kcal. Raise your estimated burn by 250 kcal a day? | accept |
| burn, logged 100, gap 250 | as lower | ... a 100 kcal daily deficit, but the scale shows a surplus of about 150 kcal. ... | accept |
| burn, logged -220, gap -250 | as higher | ... a 220 kcal daily surplus, but the scale shows a deficit of about 30 kcal. ... | accept |
| burn, logged 0, gap -250 | as higher | ... no deficit or surplus, but the scale shows a deficit of about 250 kcal. ... | accept |
| burn, logged 250, gap 250 | as lower | ... a 250 kcal daily deficit, but the scale shows no change. ... | accept |
| late, 15 Jun | You are on course for a later date | At the pace of the last 6 weeks you will reach 72 kg on 15 Jun 2027, not 11 Apr 2027. Move your date? | accept |
| late, no day | You are behind your date | At the pace of the last 6 weeks, 72 kg is too far off to put a date to. Set a new date or target. | goal |
| lean | You may be losing muscle | Since 3 Jan you have lost about 2.7 kg, and about 1.4 kg of that was lean mass. Slow down to 0.5% of your weight a week? You would reach 72 kg on 3 May 2027. | accept |
| lean, no target | as above | the same without the last sentence | accept |
| drifted | Your weight has moved | Your goal is to hold 80 kg, and your last two weigh-ins are both more than 3 kg from it. Set a new goal. | goal |
| burn_limit | The scale and your log still disagree | Your estimated burn has already been changed by 500 kcal a day, the most LifeOS will do. Check that everything you eat is logged. | none |
| few_logs, behind | Not enough logged to tell why | The scale is behind the plan, but 12 of 42 days have no full log, so the app can't tell why. | none |
| few_logs, ahead / moving | the same | The scale is ahead of the plan, but ... / Your weight is moving, but ... | none |

Plus:
- the first burn row in kJ reads "2,510 kJ daily deficit", "about 1,460 kJ" and "by 1,050 kJ a day": the scale's figure is the rounded logged figure less the rounded gap;
- `goalCardText` with `suggested: 'reached'` has the detail "You have reached 72 kg.", with `'date_passed'` "Your target date, 11 Apr 2027, has passed.", and with null or any other kind the detail it has now;
- `burnAdjustNote(-250, 'kcal')` is "Your burn here is 250 kcal a day lower than the formula gives, from a suggestion you accepted.", `(100, 'kj')` says "420 kJ a day higher", `(0, …)` is null.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/check-in-text.test.ts src/components/goal-text.test.ts`
Expected: FAIL, `checkInText` does not exist.

- [ ] **Step 3: Write the wording**, with a `switch` on `kind` so a new kind fails to compile until it has words. Then run the same command.
Expected: all pass.

- [ ] **Step 4: Commit**

`git add src/components && git commit -m "feat(goal): wording for check-ins"`

---

### Task 5: The card on Progress and the Goal screen

**Files:**
- Create: `src/components/check-in-card.tsx`, `src/app/(app)/goal/check-in-actions.ts`, `e2e/progress-check-in.spec.ts`
- Modify: `src/app/(app)/progress/page.tsx`, `src/app/(app)/goal/page.tsx`, `src/app/(app)/goal/goal-form.tsx`

**Interfaces:**
- Consumes: `loadCheckIn`, `acceptCheckIn`, `leaveCheckIn`, `checkInText`, `burnAdjustNote`, `goalCardText(…, suggested)`.
- Produces:
  ```ts
  // check-in-actions.ts, 'use server'
  export async function answerCheckIn(input: { key: string; answer: 'accept' | 'leave' }): Promise<{ ok: true } | { error: string }>;
  // check-in-card.tsx, a client component that stays mounted with shown = null so its message survives
  export function CheckInCard({ shown, on }: { shown: { text: CheckInText; key: string } | null; on: 'progress' | 'goal' }): ReactNode;
  ```

- [ ] **Step 1: Write the failing browser tests**

`beforeEach`: `fillSettings(page, 'kcal', '80')`, save Maintain at 80, then save Lose fat to 79 with the recommended plan. Going by way of Maintain ends any wait an earlier test left. `afterEach`: delete every weigh-in, because `progress.spec.ts` runs next and expects none.

```ts
test('leaves a suggestion', ...);   // weigh in 79 yesterday and 78.9 today
//   region 'You have reached 79 kg' is on Progress, and the goal card does not say 'Change your goal to Maintain'
//   'Leave it' -> the region goes, status 'Left as it is. The next suggestion can come in 14 days.' shows,
//   the goal card says 'Change your goal to Maintain to hold it.', and a reload keeps it that way
test('accepts a suggestion on the Goal screen', ...);   // the same weigh-ins, on /goal
//   'Accept' -> status 'Saved. Your goal is up to date.', radio 'Maintain' is checked and 'Weight to hold (kg)' is 79
//   Progress shows region 'Maintenance' with 'Holding 79 kg' and no suggestion
test('sends a drifted weight to the Goal screen', ...);   // save Maintain at 80, then 76.5 yesterday and 76.4 today
//   region 'Your weight has moved' has a link 'Set a new goal' that opens /goal, where the card has no such link
test('needs a connection, and fits at 360 px', ...);   // offline: both buttons disabled; scrollWidth <= 360 on both screens
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx playwright test e2e/progress-check-in.spec.ts`
Expected: FAIL, no region 'You have reached 79 kg'.

- [ ] **Step 3: Build the card**

- A `panel` section labelled by its title, text in the note style, then "Accept" (`primaryPair`) and "Leave it" (`secondaryPair`) side by side. For `action: 'goal'` the first is a link, "Set a new goal", to `goalHref('progress')`; on the Goal screen that link is left out. For `'none'` there are no buttons.
- Buttons are disabled while saving and while offline, with "Answering needs a connection." when offline, as in `goal-form.tsx`. Errors in `role="alert"`, the two messages above in `role="status"`. The status element is always in the page.
- Progress: directly under the goal card. Load the check-in in the same `Promise.all` as the past weeks, so it adds no waiting of its own.
- Goal screen: above the form. Show `burnAdjustNote` with the other notes under the plan cards. Give `GoalForm` a `key` made of the current version's kind, target, date and pace, so an accepted change fills the boxes.
- `answerCheckIn` checks the owner, calls the server function, turns a `ValidationError` into `{ error }`, logs anything else and returns `TRY_AGAIN`, and calls `revalidateScreens()` on success and on a `ValidationError`.

- [ ] **Step 4: Run them to see them pass**, and look at both screens in 360 px screenshots.

Run: `npx playwright test e2e/progress-check-in.spec.ts e2e/goal.spec.ts e2e/progress.spec.ts`
Expected: all pass.

- [ ] **Step 5: Run everything**

Run, in this order: `npx vitest run --maxWorkers=4` with `npx tsc --noEmit` and `npm run lint` beside it; then `npx playwright test`; then `npx playwright test -c playwright.pwa.config.ts`.
Expected: all pass. One installed-app test skips itself on a Monday.

- [ ] **Step 6: Commit**

`git add src e2e && git commit -m "feat(goal): suggest a change on Progress and the Goal screen"`

---

## After release

- The first burn or date suggestion needs five weekly weigh-ins from a week after the goal began, so it cannot appear for about five weeks. The reached, date-passed and drifted cards can appear at once.
- Next: fibre, with its own design.
