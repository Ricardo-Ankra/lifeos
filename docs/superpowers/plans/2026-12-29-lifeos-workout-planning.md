# Planning workouts, and consistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plan the week's training on the Week tab, complete each workout in one action, and see how many weeks in a row reached a weekly number of workouts.

**Architecture:** Planned workouts are their own table. A real workout points at the plan it completed, the way `food_log.plan_item_id` points at a planned meal, so deleting the workout reopens the plan by itself and the forecast never sees a plan. The plan's id travels inside the gym session kept on the phone, and Mark done and Skip use the existing offline queue. Runs of weeks are worked out by a pure module from the saved workouts and a small history of the weekly number.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-lifeos-workout-planning-design.md`. Read it before any task; section numbers below refer to it.

## Global Constraints

- Work in the worktree `.worktrees/weak-signal` on branch `plan-workouts`. Never touch the parent checkout: another session uses it. Paths are relative to `apps/web`; run commands from there.
- **A planned workout changes no figure** except the lines of Task 5. Do not change `src/domain/forecast.ts`.
- **A gym session is always saved,** whatever has become of its plan. A bad, foreign, removed or done plan id never refuses one.
- Limits: 1 to 1,440 whole minutes, 0 to 5,000 kcal, names to 200 characters, weekly number 1 to 14. Use the messages in `server/workouts.ts` word for word.
- Days roll over at 04:00: "today" is always `logDayFor(now)`. Weeks are Monday to Sunday.
- Planned days are today or later, up to the last day `checkPlanWeek` allows.
- Typed figures go through `typedNumber` (comma or point). An estimated burn reads "about"; a typed one does not.
- Copy: South African English, no em or en dashes, plain words. Tap targets at least 44 px (`min-h-11`). No state by colour alone. Build from `src/components/ui.ts` and `DESIGN.md`.
- Every action calls `requireOwner()`; every query is scoped by `userId`. Unexpected errors go through `logUnexpected` and return `SOMETHING_WRONG`.
- One migration, `0013_planned_workouts`, which only adds. If main gains a 0013 first, delete ours and generate it again.
- Never put `DATABASE_URL` in `.env.local`. The repo is public: no personal figures in tests.
- Run unit tests with `--maxWorkers=4`. Only one e2e run at a time (port 3100); do not start lint while one is starting. Otherwise run independent checks side by side.
- e2e specs share one database: each test removes what it makes.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push.

## Where this plan settles the design

1. "Same name" is the app's existing rule, `normaliseName`: capitals, outer and doubled spaces, and closing punctuation are ignored. Past sessions are already grouped by it.
2. If a plan was already ticked off by the time a waiting Mark done arrives, no second workout is added.
3. While a session is in progress or waiting, its row has no ⋯. If the server refused the session, the row says "Couldn't be sent" with a Fix link, as Today's gym panel does.
4. A skipped plan offers only Undo. A done plan cannot be removed until it is undone or its workout is deleted.
5. With no weekly number in force, only the count shows, with no run and no best.
6. A past week that passed its number reads "5 workouts, your number was 4".
7. The "With your planned workouts" line is also left out when it would show the same figure as Projected.
8. The service worker does not change, so `CACHE` stays `lifeos-v5` and nothing saved is cleared. `/gym?plan=` is answered from the saved `/gym` page, as `/gym?fix=` is.

## Review Focus

1. A session in progress or waiting on the phone from before this build, with no plan id: it opens and sends. (Task 6)
2. Mark done whose answer was lost, sent again after the plan has been removed: one workout, not two. (Task 3)
3. The same workout planned twice on one day: logging one ticks off the first, logging another ticks off the second. (Task 3)
4. Start tapped, then the page reloaded, or Back and Forward used, after the session was discarded: no new session. (Task 9)
5. The weight changes between planning and doing: the estimate follows the weight on the day, and a typed burn does not move. (Task 1)

## File map

| File | Responsibility |
|---|---|
| `src/domain/planned-workouts.ts` | Types, matching, workouts to come |
| `src/domain/consistency.ts` | Counting, runs and best |
| `src/server/planned-workouts.ts` | Add, change, skip, remove, copy, load |
| `src/server/plan-ticks.ts` | Linking a workout to its plan, inside a transaction |
| `src/server/planned-log.ts` | Mark done and Undo |
| `src/server/consistency.ts` | The weekly number's history and the workout days |
| `src/components/gym/gym-address.ts` | The session screen's addresses, made and read |
| `src/components/workouts/*` | Rows, forms, the Week and Today panels, and their pure wording and state |
| `src/components/week/plan-parts.tsx` | Parts moved out of `plan-slot.tsx`, shared by meals and workouts |
| `src/app/(app)/week/workout-actions.ts` | Server actions for planned workouts |
| `src/components/consistency-text.ts`, `consistency-panel.tsx` | Wording; the panel on Progress |

---

### Task 1: Planned workouts on the server

**Files:**
- Modify: `src/db/schema.ts`, `src/server/workouts.ts`
- Create: `drizzle/0013_planned_workouts.sql` (generated), `src/domain/planned-workouts.ts`, `src/server/planned-workouts.ts`
- Test: `src/server/planned-workouts.test.ts`

**Interfaces:**
- Schema. `planned_workout`: `id`, `user_id`, `day`, `kind` (enum `planned_workout_kind`), `name` text, `minutes` integer, `activity` text null, `kcal` double null (null means estimate), `position` integer, `skipped` boolean default false, `created_at`, `updated_at`, index on user and day. `weekly_number`: `user_id`, `week_start` date, `per_week` integer null (null means removed), primary key on both. On `manual_workout`: `planned_workout_id` uuid null, unique, references `planned_workout` on delete set null; `plan_link` (enum `workout_plan_link`) null. Add both tables to the exported `schema`.
- Produces, in `domain/planned-workouts.ts` (relative imports only, so the schema can use it):
  ```ts
  export const PLANNED_KINDS = ['gym', 'activity', 'other'] as const;
  export type PlannedKind = (typeof PLANNED_KINDS)[number];
  /** How a workout came to tick off its plan: Mark done, by matching, or a session started from it. */
  export const PLAN_LINKS = ['marked', 'matched', 'started'] as const;
  export type PlanLink = (typeof PLAN_LINKS)[number];
  export type PlannedStatus = 'planned' | 'skipped' | 'done';
  export type NewPlannedWorkout = { kind: PlannedKind; name: string; activity?: string; hard?: boolean; minutes: number; kcal?: number; days: Day[] };
  /** Sunday of the eighth week ahead. */
  export function lastPlanDay(today: Day): Day;
  ```
- Produces, in `server/planned-workouts.ts`:
  ```ts
  export type DoneView = { workoutId: string; link: PlanLink; name: string; day: Day; minutes: number; kcal: number; isEstimate: boolean; activity: string | null; gymSessionId: string | null };
  /** `kcal` is the typed burn or the estimate for the weight on that day; null when no weight is known. */
  export type PlannedWorkoutView = { id: string; day: Day; kind: PlannedKind; name: string; activity: string | null; minutes: number; kcal: number | null; isEstimate: boolean; weightKg: number | null; status: PlannedStatus; done: DoneView | null };
  export type DayWorkouts = { day: Day; planned: PlannedWorkoutView[]; alsoDone: { id: string; name: string; minutes: number }[]; hasWorkout: boolean };
  export type PastSession = { name: string; minutes: number; hard: boolean; kcal: number | null }; // kcal: typed only
  export async function loadWeekWorkouts(db: Db, userId: string, weekStart: Day): Promise<DayWorkouts[]>;
  export async function listPastSessions(db: Db, userId: string, today: Day): Promise<PastSession[]>; // one a name, latest first
  export async function addPlannedWorkouts(db: Db, userId: string, input: NewPlannedWorkout, now: Date): Promise<string[]>;
  export async function changePlannedWorkout(db: Db, userId: string, id: string, input: { day: Day; minutes: number; kcal?: number }, now: Date): Promise<void>;
  export async function skipPlannedWorkout(db: Db, userId: string, id: string): Promise<void>;
  export async function unskipPlannedWorkout(db: Db, userId: string, id: string): Promise<void>;
  export async function removePlannedWorkout(db: Db, userId: string, id: string): Promise<void>;
  ```
- In `workouts.ts`, export `weightsByDay(db, userId): Promise<(day: Day) => number | null>`, which reads the weigh-ins once, and have `weightOn` use it.

- [ ] **Step 1: Write the failing tests**

`now` is Wednesday 16 Dec 2026, 13:00Z; the profile has `startWeightKg: 80`. `plan(input, ...days)` calls `addPlannedWorkouts`; `on(day)` returns that day of `loadWeekWorkouts`; `messageOf` is the helper in `gym-sessions.test.ts`; `addSession(over)` saves a gym session through `saveGymSession`. Insert rows straight into the table for days gone by.

```ts
const legs = { kind: 'gym', name: 'Legs', minutes: 60 } as const;
const hiit = { kind: 'activity', name: '', activity: 'hiit', minutes: 30 } as const;

it('plans one workout on several days, with its burn estimated', async () => {
  expect(await plan(legs, WED, FRI)).toHaveLength(2);
  await plan({ ...legs, name: 'Legs hard', hard: true }, FRI);
  await plan(hiit, FRI);
  await plan({ kind: 'other', name: 'Padel', minutes: 90, kcal: 612 }, FRI);
  expect((await on(FRI)).planned.map((p) => [p.name, p.activity, p.kcal, p.isEstimate, p.status])).toEqual([
    ['Legs', 'weights', 280, true, 'planned'], ['Legs hard', 'weights-hard', 480, true, 'planned'],
    ['HIIT', 'hiit', 280, true, 'planned'], ['Padel', null, 612, false, 'planned'],
  ]);
  expect((await on(WED)).planned).toHaveLength(1);
});
it('keeps a gym session named after an activity under its own name', async () => {
  await plan({ ...legs, name: 'Yoga' }, FRI);
  expect((await on(FRI)).planned[0]).toMatchObject({ name: 'Yoga', activity: 'weights' });
});
it('estimates again for the weight on the day, and leaves a typed burn', async () => {
  await plan(legs, WED); await plan({ ...legs, kcal: 300 }, WED);
  await upsertWeighIn(db, userId, WED, 100, now);
  expect((await on(WED)).planned.map((p) => p.kcal)).toEqual([350, 300]);
});
it.each([
  [legs, ['2026-12-15'], 'Choose today or a later day.'],
  [legs, ['2027-02-15'], 'You can plan up to 8 weeks back or ahead.'],
  [legs, [], 'Choose from 1 to 7 days.'],
  [{ ...legs, name: ' ' }, [FRI], 'Enter a name.'],
  [{ ...legs, minutes: 0 }, [FRI], 'Duration must be from 1 to 1,440 minutes.'],
  [{ ...hiit, activity: 'nope' }, [FRI], 'Choose an activity from the list.'],
  [{ kind: 'other', name: 'Padel', minutes: 90 }, [FRI], 'Enter the energy, or choose an activity to estimate it.'],
])('refuses %o on %o', async (input, days, message) => expect(await messageOf(plan(input, ...days))).toBe(message));
it('accepts the last Sunday of the eighth week ahead', async () => {
  expect(lastPlanDay(WED)).toBe('2027-02-14');
  expect(await plan(legs, '2027-02-14')).toHaveLength(1);
});

it('changes the day, the minutes and the burn', async () => {
  // Legs, last Monday, inserted. Moved to Friday behind HIIT with 90 min: last in Friday's list, 420 kcal, still an estimate.
  // Then { day: FRI, minutes: 90, kcal: 500 }: 500, typed. Then with no kcal: 420, an estimate again.
  // A missed one keeps its own day gone by when only the minutes change; any other day gone by is refused.
  // An 'other' with a blank burn is refused with 'Enter the energy.'
});
it('skips on any day, undoes it, and removes', async () => { /* Friday's from Wednesday: 'skipped', then 'planned', then gone */ });
it('will not change, skip or remove one that is done', async () => {
  // Link a workout to it directly. Each says 'This workout is already done.' and nothing changes.
});
it('shows the real workout once done, on the plan’s own day', async () => {
  // Link a workout of 65 min, 410 kcal, typed, on Thursday to Wednesday's Legs: Wednesday's row is 'done' with those figures
  // and day THU; Thursday's alsoDone is [] but its hasWorkout is true.
});
it('lists workouts with no plan, and marks the days', async () => {
  // Walking on Wednesday by addWorkout: alsoDone [{ name: 'Walking', minutes: 40 }], hasWorkout true.
  // Friday with only a skipped plan: hasWorkout false.
});
it('gives the latest session of each name, with a burn only if it was typed', async () => {
  // Legs 60 min on 1 Dec; 'legs ' 75 min, hard, 500 kcal typed, on 8 Dec; Push 45 min on 10 Dec
  expect(await listPastSessions(db, userId, WED)).toEqual([
    { name: 'Push', minutes: 45, hard: false, kcal: null }, { name: 'legs', minutes: 75, hard: true, kcal: 500 }]);
});
it('keeps each owner’s plans apart', async () => { /* another user loads none; change, skip and remove throw NotFoundError */ });
```
Fill in the commented bodies with the assertions they name.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm exec vitest run src/server/planned-workouts.test.ts`. Expected: FAIL, cannot find `./planned-workouts`.

- [ ] **Step 3: Add the schema and generate the migration**

Run: `pnpm db:generate --name planned_workouts`. Expected: `drizzle/0013_planned_workouts.sql` with two `CREATE TYPE`, two `CREATE TABLE` and two `ADD COLUMN`, and no `DROP` or change to an existing column.

- [ ] **Step 4: Implement the module**

Validate through `prepareWorkout` with `day` left out, since it refuses days more than 7 ahead, then check the days separately. Afterwards put a gym session's own name back, as `prepareSession` does. Store `kcal: null` when none was typed. Every write to one plan runs in a transaction that locks its row (`for('update')`) and then reads the link in a second statement, so it cannot cross with a tick-off. A new or moved plan goes to the end of its day. Order a day by `position`, then `createdAt`.

- [ ] **Step 5: Run the tests and the type check**

Run: `pnpm exec vitest run src/server/planned-workouts.test.ts src/server/workouts.test.ts` and `pnpm exec tsc --noEmit`. Expected: PASS, no errors.

- [ ] **Step 6: Commit**: `feat(plan): keep planned workouts, with an estimated burn`

---

### Task 2: Copy last week's workouts

**Files:**
- Modify: `src/server/planned-workouts.ts`
- Test: `src/server/planned-workouts.test.ts`

**Interfaces:**
- Consumes: `listPastSessions`, the `planned_workout` table.
- Produces:
  ```ts
  /** Whether copying into this week would add anything (section 4.4). */
  export async function canCopyWorkouts(db: Db, userId: string, weekStart: Day, now: Date): Promise<boolean>;
  /** Returns how many were copied. */
  export async function copyLastWeekWorkouts(db: Db, userId: string, weekStart: Day, now: Date): Promise<number>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
describe('copying last week', () => {
  // Last week, inserted: Mon 7 Dec Legs 60 min; Wed 9 Dec HIIT 30 min, skipped; Fri 11 Dec Legs 60 min, done; Fri 11 Dec Padel 90 min, 612 kcal typed.
  // Also an unplanned walk on Fri 11 Dec, and a session 'legs' of 75 min, hard, 500 kcal typed, on Mon 14 Dec.
  it('copies the plan from today on, with a gym session’s latest figures', async () => {
    expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(true);
    expect(await copyLastWeekWorkouts(db, userId, WEEK, now)).toBe(3);
    expect((await on('2026-12-14')).planned).toEqual([]);
    expect((await on(WED)).planned).toMatchObject([{ name: 'HIIT', minutes: 30, kcal: 280, isEstimate: true, status: 'planned' }]);
    expect((await on(FRI)).planned).toMatchObject([
      { name: 'Legs', minutes: 75, activity: 'weights-hard', kcal: 500, isEstimate: false, status: 'planned', done: null },
      { name: 'Padel', minutes: 90, kcal: 612 }]);
    expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(false);
  });
  it('is not offered into a week gone by, or one with any planned workout, even a skipped one', async () => {});
  it('is not offered when last week’s would all land on days gone by', async () => {}); // only Mon and Tue planned last week
  it('copies once when asked twice at the same time', async () => {
    const counts = await Promise.allSettled([1, 2].map(() => copyLastWeekWorkouts(db, userId, WEEK, now)));
    expect(counts.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    expect((await on(FRI)).planned).toHaveLength(2);
  });
});
```
In the two empty tests, set up the state named and expect `canCopyWorkouts` to be false. A second copy is refused with `{ form: 'This week already has workouts planned.' }`.

- [ ] **Step 2: Run them.** Expected: FAIL, `canCopyWorkouts is not a function`.
- [ ] **Step 3: Implement.** Inside the transaction, lock the source rows first and only then check that the target week is empty, so two copies at once cannot both pass.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit**: `feat(plan): copy last week's workouts`

---

### Task 3: Ticking off a plan

**Files:**
- Modify: `src/domain/planned-workouts.ts`, `src/domain/gym-book.ts`, `src/server/workouts.ts`, `src/server/gym-sessions.ts`
- Create: `src/server/plan-ticks.ts`, `src/server/planned-log.ts`
- Test: `src/domain/planned-workouts.test.ts`, `src/server/planned-log.test.ts`, `src/server/gym-sessions.test.ts`

**Interfaces:**
- Produces, in `domain/planned-workouts.ts`:
  ```ts
  /** The plan a newly logged workout ticks off, from those still open in the order they are listed: by name, else by activity. */
  export function matchPlanned<T extends { kind: PlannedKind; name: string; activity: string | null }>(workout: { name: string; activity: string | null }, open: T[]): T | undefined;
  /** What Mark done sends. The phone makes `workoutId`, so sending it twice saves it once. */
  export type DoneWorkout = { workoutId: string; plannedId: string; day: Day; name: string; activity: string | null; minutes: number; kcal?: number };
  ```
- Produces, in `domain/gym-book.ts`: `FinishedSession` gains `plannedId?: string`.
- Produces, in `server/plan-ticks.ts`, both called inside the caller's transaction. This file must not import `workouts.ts`, which imports it:
  ```ts
  /** Locks the plan and links the workout to it, clearing a skip. False when it is gone, already done or not the owner's. */
  export async function tickOff(tx: Db, userId: string, plannedId: string, workoutId: string, link: 'marked' | 'started'): Promise<boolean>;
  export async function tickOffMatching(tx: Db, userId: string, workout: { id: string; day: Day; name: string; activity: string | null }): Promise<void>;
  ```
- Produces, in `server/planned-log.ts`:
  ```ts
  export async function markWorkoutDone(db: Db, userId: string, input: DoneWorkout, now: Date): Promise<{ workoutId: string }>;
  export async function undoWorkoutDone(db: Db, userId: string, plannedId: string): Promise<void>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// domain/planned-workouts.test.ts
const gym = (name: string) => ({ kind: 'gym' as const, name, activity: 'weights' });
const act = (name: string, activity: string) => ({ kind: 'activity' as const, name, activity });
it.each([
  [{ name: ' legs', activity: 'weights-hard' }, [act('Weights', 'weights'), gym('Legs')], 1], // the name wins over an earlier activity
  [{ name: 'Push', activity: 'weights-hard' }, [gym('Legs'), act('Weights', 'weights')], 1],
  [{ name: 'Push', activity: 'weights' }, [gym('Legs')], undefined], // a planned session goes by its name only
  [{ name: 'Evening walk', activity: 'walk' }, [act('Walking', 'walk'), act('Walking', 'walk')], 0],
  [{ name: 'Padel', activity: null }, [{ kind: 'other' as const, name: 'padel', activity: null }], 0],
  [{ name: 'Tennis', activity: null }, [{ kind: 'other' as const, name: 'Padel', activity: null }], undefined],
])('%o against %o', (workout, open, index) => expect(matchPlanned(workout, open)).toBe(index === undefined ? undefined : open[index]));

// server/planned-log.test.ts, `now` and helpers as in Task 1
it('marks done with the figures sent, on the planned day', async () => {
  const [plannedId] = await plan(hiit, WED);
  const sent = { workoutId: id(1), plannedId, day: WED, name: 'HIIT', activity: 'hiit', minutes: 45 };
  expect(await markWorkoutDone(db, userId, sent, now)).toEqual({ workoutId: id(1) });
  expect((await on(WED)).planned[0]).toMatchObject({ status: 'done', done: { link: 'marked', minutes: 45, kcal: 420, isEstimate: true } });
  // Again, and from a second phone with its own id: still one workout.
  await markWorkoutDone(db, userId, sent, now);
  expect(await markWorkoutDone(db, userId, { ...sent, workoutId: id(2) }, now)).toEqual({ workoutId: id(1) });
  expect(await listWorkouts(db, userId, WED)).toHaveLength(1);
});
it('saves the workout without a plan once the plan has gone, once however often it is sent', async () => {
  // Remove the plan, then send twice: one workout. In a second case: send, delete the plan row, send again: still one.
  // Another planned HIIT on the same day is not ticked off by it.
});
it('ticks off a plan skipped meanwhile, and leaves it not done if the workout is then deleted', async () => {}); // 'planned', not 'skipped'
it('keeps a planned session’s name and effort when marked done without sets', async () => {}); // 'Legs', weights-hard, no gym session
it('refuses a day still to come', async () => {}); // 'You can mark a workout done on its day or later.'
it('undoes by deleting a marked workout, by unlinking a matched one, and not at all for a started session', async () => {
  // started: ValidationError { form: 'Delete the session from its own screen.' }, and the session is still there
});
it('ticks off a matching plan when a workout is added, one at a time', async () => {
  await plan(hiit, WED); await plan(hiit, WED);
  await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now); // the first is done, 'matched'
  await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now); // now both are
});
it('leaves plans on other days, skipped plans, and edits alone', async () => {}); // updateWorkout to a matching name links nothing, and moving a linked workout keeps its link
it('gives nobody else’s plan away', async () => {}); // another user's plannedId: their plan stays open, the workout is saved for the caller

// server/gym-sessions.test.ts
it('ticks off the plan it was started from, whatever it is called by now', async () => {}); // name 'Chest', plan 'Legs': 'started'
it.each(['removed', 'done', 'skipped', 'not an id'])('saves a session whose plan is %s', async (state) => {
  // removed, not an id: saved, then matched by name like any other. done: saved, the first link stays. skipped: ticked off, 'started'.
});
it('ticks off a same-day plan of the same name when not started from one', async () => {}); // 'matched'
```
Write out every body with the assertions its comment names.

- [ ] **Step 2: Run them.** Expected: FAIL, missing modules and functions.

- [ ] **Step 3: Implement**

`tickOffMatching` locks that day's plans that are not skipped, in list order, then reads which are linked in a second statement, then calls `matchPlanned`. `addWorkout` becomes one transaction: insert, then `tickOffMatching`. `saveGymSession` calls `tickOff(..., 'started')` when there is a plan id, and `tickOffMatching` when there is none or that gave false. In `sessionSchema`, `plannedId: z.uuid().optional().catch(undefined)`; `updateGymSession` ignores it. `markWorkoutDone`: a workout already saved under `workoutId` is the answer; else lock the plan, answer with its workout if it is done, else insert under `workoutId` with the name as sent and tick off. A malformed `plannedId` counts as a plan that has gone. Catch the unique violation as `saveGymSession` does.

- [ ] **Step 4: Run the server and domain tests**

Run: `pnpm exec vitest run src/server src/domain --maxWorkers=4`. Expected: PASS, the older workout and session tests included.

- [ ] **Step 5: Commit**: `feat(plan): tick off a planned workout by each route`

---

### Task 4: Consistency

**Files:**
- Create: `src/domain/consistency.ts`, `src/server/consistency.ts`, `src/components/consistency-text.ts`, `src/components/consistency-panel.tsx`
- Modify: `src/app/(app)/progress/page.tsx`, `src/app/(app)/progress/actions.ts`, `src/app/(app)/today/page.tsx`
- Test: `src/domain/consistency.test.ts`, `src/server/consistency.test.ts`, `src/components/consistency-text.test.ts`, `e2e/progress.spec.ts`

**Interfaces:**
- Consumes: the `weekly_number` table (Task 1).
- Produces:
  ```ts
  // domain/consistency.ts
  export type NumberChange = { weekStart: Day; perWeek: number | null };
  /** `days`: the day of every logged workout, one entry a workout, in any order. */
  export type TrainingRecord = { changes: NumberChange[]; days: Day[] };
  export type WeekCount = { count: number; target: number | null };
  export type Consistency = WeekCount & { run: number; best: number };
  export function weekCount(record: TrainingRecord, weekStart: Day, today: Day): WeekCount;
  export function consistencyOf(record: TrainingRecord, today: Day): Consistency;
  // server/consistency.ts
  export async function loadTrainingRecord(db: Db, userId: string): Promise<TrainingRecord>;
  export async function setWeeklyNumber(db: Db, userId: string, perWeek: number | null, now: Date): Promise<void>;
  // components/consistency-text.ts
  export function countText(c: WeekCount): string;
  export function runText(c: Consistency): string | null; // Progress
  export function todayConsistencyText(c: Consistency): string | null;
  export function pastWeekCountText(c: WeekCount): string | null; // null when that week had no number
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// domain/consistency.test.ts. Today is Wednesday 16 Dec; weeks start 16, 23 and 30 Nov, 7 and 14 Dec.
const times = (day: Day, n: number): Day[] => Array(n).fill(day);
const of = (changes: [Day, number | null][], ...days: Day[][]) =>
  consistencyOf({ changes: changes.map(([weekStart, perWeek]) => ({ weekStart, perWeek })), days: days.flat() }, '2026-12-16');
const three = [times('2026-11-23', 2), times('2026-12-06', 2), times('2026-12-07', 2)]; // 6 Dec is a Sunday

it('counts the current week once it is reached, and does not break on it before', () => {
  expect(of([['2026-11-23', 2]], ...three, times('2026-12-14', 1))).toEqual({ count: 1, target: 2, run: 3, best: 3 });
  expect(of([['2026-11-23', 2]], ...three, times('2026-12-14', 2))).toEqual({ count: 2, target: 2, run: 4, best: 4 });
});
it('ends a run at a week that fell short, and keeps the best', () =>
  expect(of([['2026-11-16', 2]], times('2026-11-16', 3), times('2026-11-23', 2), times('2026-11-30', 1), times('2026-12-07', 2)))
    .toEqual({ count: 0, target: 2, run: 1, best: 2 }));
it('keeps the number a finished week had', () =>
  expect(of([['2026-11-23', 2], ['2026-12-14', 4]], ...three)).toEqual({ count: 0, target: 4, run: 3, best: 3 }));
it('passes over weeks without a number', () =>
  expect(of([['2026-11-23', 2], ['2026-11-30', null], ['2026-12-07', 3]], times('2026-11-23', 2), times('2026-12-07', 3)))
    .toMatchObject({ run: 2, best: 2 }));
it('starts at the week a number was first set', () =>
  expect(of([['2026-12-14', 2]], ...three)).toEqual({ count: 0, target: 2, run: 0, best: 0 }));
it('leaves out a day still to come', () => expect(of([], ['2026-12-16', '2026-12-18']).count).toBe(1));

// server/consistency.test.ts
// setWeeklyNumber on Wednesday saves { weekStart: '2026-12-14', perWeek: 4 }; again with 3 the same week leaves one row, 3;
// on 21 Dec with 5 adds a second row and leaves the first; null is stored as null.
// 0, 15, 2.5 and NaN are refused with { perWeek: 'Choose a whole number from 1 to 14.' }.
// loadTrainingRecord gives two entries for two workouts on one day, a gym session's and a marked-done one's included, and nothing of another user's.

// components/consistency-text.test.ts
it.each([
  [{ count: 2, target: 4 }, '2 of 4 workouts this week'], [{ count: 0, target: 1 }, '0 of 1 workout this week'],
  [{ count: 4, target: 4 }, '4 of 4 workouts this week'], [{ count: 5, target: 4 }, '5 workouts this week, your number is 4'],
  [{ count: 1, target: null }, '1 workout this week'], [{ count: 2, target: null }, '2 workouts this week'],
])('%o', (c, text) => expect(countText(c)).toBe(text));
it.each([
  [0, 0, null, '2 of 4 workouts this week'],
  [0, 6, 'Best: 6 weeks', '2 of 4 workouts this week'],
  [0, 1, 'Best: 1 week', '2 of 4 workouts this week'],
  [1, 1, '1 week so far', '2 of 4 workouts this week · 1 week so far'],
  [1, 6, '1 week so far. Best: 6', '2 of 4 workouts this week · 1 week so far'],
  [3, 6, '3 weeks in a row. Best: 6', '2 of 4 workouts this week · 3 weeks in a row'],
  [3, 3, '3 weeks in a row, your best yet', '2 of 4 workouts this week · 3 weeks in a row, your best yet'],
])('a run of %i with a best of %i', (run, best, progress, today) => {
  const c = { count: 2, target: 4, run, best };
  expect([runText(c), todayConsistencyText(c)]).toEqual([progress, today]);
});
it('says no run without a number, and nothing on Today without a workout', () => {
  expect(runText({ count: 2, target: null, run: 3, best: 3 })).toBeNull();
  expect(todayConsistencyText({ count: 2, target: null, run: 3, best: 3 })).toBe('2 workouts this week');
  expect(todayConsistencyText({ count: 0, target: null, run: 0, best: 0 })).toBeNull();
});
it('words a past week', () => {
  expect(pastWeekCountText({ count: 3, target: 4 })).toBe('3 of 4 workouts');
  expect(pastWeekCountText({ count: 5, target: 4 })).toBe('5 workouts, your number was 4');
  expect(pastWeekCountText({ count: 3, target: null })).toBeNull();
});
```

- [ ] **Step 2: Run them.** Expected: FAIL, missing modules.
- [ ] **Step 3: Implement the rules, the server and the wording.** Setting the number upserts the row of the current week.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Show it**

`ConsistencyPanel` (a client component, a region named "Consistency") sits above Strength: `countText`, `runText`, and a button "Change", or "Set a weekly number" when none is in force. The button opens a form in place: "Workouts a week" (`inputMode="numeric"`), Save, and "Remove the number" when there is one. Actions `saveWeeklyNumber(previous: EntryState, form)` and `removeWeeklyNumber()` go in `progress/actions.ts`. Offline, the form's buttons are disabled and `OfflineNote` shows in it. Each past week also shows `pastWeekCountText` on its own line. On Today, the text goes under `WeekPill`, for today only.

- [ ] **Step 6: Add the e2e test**, in `e2e/progress.spec.ts`

`a weekly number is set, counted and removed`: set 14; the panel reads "N of 14 workouts this week" and Today shows the same words. Add a 20 minute walk through Add workout: N + 1 on both. Enter 15: "Choose a whole number from 1 to 14." under the field. Remove the number: "Set a weekly number" is back. Delete the walk.

Run: `pnpm e2e e2e/progress.spec.ts e2e/today.spec.ts`. Expected: PASS.

- [ ] **Step 7: Commit**: `feat(progress): a weekly number of workouts, and weeks in a row`

---

### Task 5: The forecast with planned workouts

**Files:**
- Modify: `src/domain/planned-workouts.ts`, `src/server/week.ts`, `src/components/forecast-strip-lines.ts`, `src/components/forecast-strip.tsx`, `src/app/(app)/week/page.tsx`
- Test: `src/domain/planned-workouts.test.ts`, `src/server/week.test.ts`, `src/components/forecast-strip.test.ts`, `src/components/balance-text.test.ts`

**Interfaces:**
- Consumes: `loadWeekWorkouts`, `DayWorkouts` (Task 1).
- Produces:
  ```ts
  // domain/planned-workouts.ts
  export type WorkoutToCome = { day: Day; minutes: number; kcal: number };
  /** Planned, today or later, neither done nor skipped, and with a burn known. */
  export function workoutsToCome(days: { planned: { day: Day; status: PlannedStatus; minutes: number; kcal: number | null }[] }[], today: Day): WorkoutToCome[];
  // server/week.ts
  /** The week's forecast as if these workouts were already logged. Only the Week tab asks for it. */
  export async function loadForecastWith(db: Db, userId: string, weekStart: Day, now: Date, extra: WorkoutToCome[]): Promise<WeekForecast | null>;
  // forecast-strip-lines.ts. `withPlanned` is the forecast from loadForecastWith.
  export function plannedLine(f: WeekForecast, withPlanned: WeekForecast, unit: EnergyUnit): StripLine | null;
  export function plannedDayText(f: WeekForecast, withPlanned: WeekForecast, dayIndex: number, workouts: number, unit: EnergyUnit): string | null;
  // ForecastStrip gains an optional prop: withPlanned?: WeekForecast | null
  ```

- [ ] **Step 1: Write the failing tests**

Give `specWeek` and `balanceWeek` an `exercise?: Record<number, DayInput['exercise']>` option, by day index.

```ts
// forecast-strip.test.ts. 400 kcal in an hour is 273 after the baseline burn of 3,050 a day.
const hour = (kcal: number) => [{ kcal, hours: 1 }];
const LABEL = 'With your planned workouts';
describe('plannedLine', () => {
  const f = specWeek({ now: THURSDAY_END });
  it('says where the week would land', () => {
    expect(plannedLine(f, specWeek({ now: THURSDAY_END, exercise: { 4: hour(400) } }), 'kcal')).toEqual({ label: LABEL, text: '7,470 of 7,700 deficit' });
  });
  it('is left out when nothing is added, or too little to show', () => {
    expect(plannedLine(f, f, 'kcal')).toBeNull();
    expect(plannedLine(f, specWeek({ now: THURSDAY_END, exercise: { 4: hour(130) } }), 'kcal')).toBeNull();
  });
  it('is left out when Projected is', () => {
    const late = { now: new Date('2026-12-20T18:00:00Z'), foodKcal: [2075, 2075] };
    expect(plannedLine(specWeek(late), specWeek({ ...late, exercise: { 6: hour(400) } }), 'kcal')).toBeNull();
  });
  it('follows Projected in the strip', () => {}); // render ForecastStrip with withPlanned: the dt after Projected's is LABEL
  it('says nothing under a day on fat loss', () =>
    expect(plannedDayText(f, specWeek({ now: THURSDAY_END, exercise: { 4: hour(400) } }), 4, 1, 'kcal')).toBeNull());
});

// balance-text.test.ts, for both kinds
it.each(['maintenance', 'muscle_gain'] as const)('%s: a planned workout is more to eat', (kind) => {
  const f = balanceWeek(kind), more = balanceWeek(kind, [], { exercise: { 4: hour(400), 5: hour(400) } });
  expect(plannedLine(f, more, 'kcal')?.text).toBe('about 550 kcal more to eat this week');
  expect(plannedLine(f, more, 'kj')?.text).toBe('about 2,280 kJ more to eat this week');
  expect(plannedDayText(f, more, 4, 1, 'kcal')).toBe('About 270 kcal more to eat once your workout is done');
  expect(plannedDayText(f, more, 5, 2, 'kcal')).toBe('About 270 kcal more to eat once your workouts are done');
  expect(plannedDayText(f, more, 3, 0, 'kcal')).toBeNull();
});

// week.test.ts
it('adds workouts to come by the existing rules, and changes nothing else that is loaded', async () => {
  await fillProfile();
  const before = await loadWeekForecast(db, userId, WEEK, now);
  if (before.status !== 'ok') throw new Error('incomplete');
  await addPlannedWorkouts(db, userId, { kind: 'activity', name: '', activity: 'hiit', minutes: 60, kcal: 400, days: ['2026-12-18'] }, now);
  expect(await loadWeekForecast(db, userId, WEEK, now)).toEqual(before);
  const withPlanned = await loadForecastWith(db, userId, WEEK, now, [{ day: '2026-12-18', minutes: 60, kcal: 400 }]);
  expect(withPlanned!.projected - before.forecast.projected).toBeCloseTo(400 - before.forecast.baselineKcal / 24, 6);
});

// domain/planned-workouts.test.ts: workoutsToCome keeps today and later 'planned' ones, and drops yesterday's, 'done', 'skipped' and a null burn.
```

- [ ] **Step 2: Run them.** Expected: FAIL, missing functions.
- [ ] **Step 3: Implement.** `build` in `week.ts` takes the extra workouts and adds them to `exercise` only. The balance line adds up the rise in `days[i].goalIntake`.
- [ ] **Step 4: Wire the Week page.** Call `loadForecastWith` only when there is a workout to come. Pass `withPlanned` to `ForecastStrip`, and show `plannedDayText` under the day's target. The label may wrap; at 360 px it must not squeeze the figure onto three lines.
- [ ] **Step 5: Run** the four test files, `pnpm exec tsc --noEmit` and `git diff --stat src/domain/forecast.ts`. Expected: PASS, no errors, no diff.
- [ ] **Step 6: Commit**: `feat(week): show the week with the planned workouts done`

---

### Task 6: A session that knows its plan

**Files:**
- Create: `src/components/gym/gym-address.ts`
- Modify: `src/components/gym/draft.ts`, `gym-store.ts`, `gym-link.tsx`, `gym-screen.tsx`
- Test: `src/components/gym/gym-address.test.ts`, `draft.test.ts`, `gym-store.test.ts`

**Interfaces:**
- Consumes: `FinishedSession.plannedId` (Task 3).
- Produces:
  ```ts
  // gym-address.ts
  export type PlanAsked = { id: string; name: string };
  export function gymHref(to?: { day?: Day; fix?: string; plan?: PlanAsked }): string;
  export function planAsked(search: string): PlanAsked | null;
  /** The same address without the plan, so loading it again starts nothing. */
  export function withoutPlan(search: string): string;
  // draft.ts: Draft gains `plannedId?: string`; startDraft also takes `plan?: PlanAsked`
  // gym-link.tsx: GymLink gains `plan?: PlanAsked`
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// gym-address.test.ts
it('makes each address and reads the plan back', () => {
  expect(gymHref()).toBe('/gym');
  expect(gymHref({ fix: 'a' })).toBe('/gym?fix=a');
  const href = gymHref({ day: '2026-12-14', plan: { id: 'p1', name: 'Legs & core' } });
  const { pathname, search } = new URL(href, 'http://x');
  expect([pathname, planAsked(search)]).toEqual(['/gym', { id: 'p1', name: 'Legs & core' }]);
  expect(withoutPlan(search)).toBe('?day=2026-12-14');
  expect(withoutPlan('?plan=p1&name=Legs')).toBe('');
  expect(planAsked('?day=2026-12-14')).toBeNull();
});

// draft.test.ts
it('starts from a plan, under its name, with the copy’s sets', () => {
  const plan = { id: 'p1', name: 'Legs' };
  const draft = startDraft({ id: 'a', now, day: DAY, live: true, book, copy: null, plan });
  expect(draft).toMatchObject({ name: 'Legs', plannedId: 'p1', exercises: [] });
  const renamed = changeDraft(draft, { type: 'rename', name: 'Push' });
  const sent = toFinished(renamed, { minutes: 60, hard: false });
  expect(sent).toMatchObject({ name: 'Push', plannedId: 'p1' });
  expect(fromFinished(sent, book).plannedId).toBe('p1'); // a refused session, corrected, still ticks off its plan
});
it('has no plan id when not started from one', () => {
  const draft = startDraft({ id: 'a', now, day: DAY, live: true, book, copy: null });
  expect('plannedId' in toFinished(draft, { minutes: 60, hard: false })).toBe(false);
});

// gym-store.test.ts
it('keeps the plan of a session in progress and of a waiting one after the app is closed', () => {});
it('opens a session in progress and a waiting one kept before plans existed', () => {
  // Storage text written by hand with no plannedId: both are there, `unreadable` is false, and the draft can be finished.
});
it('drops a plan id that is not text, and keeps the session', () => {}); // plannedId: 5, in the draft and in a waiting session
```
Use the constants already in each test file, and fill in the store tests with `phoneStorage`, `draftOf` and `finished`.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement the address, the draft and the store.** `VERSION` in the store stays 1.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Start from the address, in `gym-screen.tsx`**

Read `planAsked(window.location.search)` once, when `state` is first known, the way `refusedToFix` is. In a layout effect placed after the one that calls `offerBook`:

1. Take the plan out of the address with `window.history.replaceState`, whatever happens next.
2. If a session with that `plannedId` is in progress, show it.
3. If one is already waiting, start nothing and show the list.
4. If another session is in progress, show the existing "Finish or discard X first." view, with Continue.
5. Otherwise start one, copying the latest session whose name matches by `normaliseName`.

Until that has run the screen says "Opening", so the list never shows in between. With `pastDay`, the session is for that day, as when chosen from the list.

- [ ] **Step 6: Run** `pnpm exec vitest run src/components/gym`, `pnpm exec tsc --noEmit`, then `pnpm e2e e2e/gym.spec.ts`. Expected: PASS. Starting from a plan gets its e2e tests in Task 9, once there is a button for it.
- [ ] **Step 7: Commit**: `feat(gym): start a session from a planned workout`

---

### Task 7: Actions, and what waits without a connection

**Files:**
- Create: `src/app/(app)/week/workout-actions.ts`, `src/components/workouts/figures.ts`
- Modify: `src/app/(app)/form-fields.ts`, `src/app/(app)/week/actions.ts`, `src/components/offline-queue.ts`
- Test: `src/components/offline-queue.test.ts`, `src/components/offline-queue-actions.test.ts`, `src/components/workouts/figures.test.ts`

**Interfaces:**
- Consumes: everything `server/planned-workouts.ts` and `server/planned-log.ts` produce.
- Produces:
  ```ts
  // form-fields.ts, moved from week/actions.ts, where a 'use server' file would expose it
  export type PlanResult = { error?: string };
  export async function planChange(what: string, change: (userId: string) => Promise<unknown>): Promise<PlanResult>;
  // week/workout-actions.ts
  export type FormResult = { ok: true } | { errors: Record<string, string> };
  export async function addPlannedWorkoutsAction(input: NewPlannedWorkout): Promise<FormResult>;
  export async function changePlannedWorkoutAction(id: string, input: { day: Day; minutes: number; kcal?: number }): Promise<FormResult>;
  export async function skipPlannedWorkoutAction(id: string): Promise<PlanResult>;
  export async function unskipPlannedWorkoutAction(id: string): Promise<PlanResult>;
  export async function removePlannedWorkoutAction(id: string): Promise<PlanResult>;
  export async function copyLastWeekWorkoutsAction(weekStart: Day): Promise<PlanResult>;
  export async function markWorkoutDoneAction(workout: DoneWorkout): Promise<PlanResult>;
  export async function undoWorkoutDoneAction(plannedId: string): Promise<PlanResult>;
  // offline-queue.ts, two more kinds. `pending(plannedId)` is true while either waits.
  | { id: string; kind: 'workoutDone'; workout: DoneWorkout }
  | { id: string; kind: 'workoutSkip'; plannedId: string }
  // workouts/figures.ts, the server's rules and words, so nothing that waits is refused later
  export function estimateFor(activity: string | null, weightKg: number | null, minutes: string): number | null;
  export function readFigures(typed: { minutes: string; kcal: string }, about: { activity: string | null; weightKg: number | null }):
    { figures: { minutes: number; kcal?: number } } | { errors: { minutes?: string; kcal?: string } };
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// figures.test.ts
const hiit = { activity: 'hiit', weightKg: 80 };
it.each([
  [{ minutes: '30', kcal: '' }, hiit, { figures: { minutes: 30 } }],
  [{ minutes: '30', kcal: '312,5' }, hiit, { figures: { minutes: 30, kcal: 312.5 } }],
  [{ minutes: '30,5', kcal: '' }, hiit, { errors: { minutes: 'Duration must be a whole number of minutes.' } }],
  [{ minutes: '', kcal: '5001' }, hiit, { errors: { minutes: 'Duration must be from 1 to 1,440 minutes.', kcal: 'Calories burned must be from 0 to 5,000 kcal.' } }],
  [{ minutes: '600', kcal: '' }, hiit, { errors: { minutes: 'That is too long to estimate. Enter the energy yourself.' } }], // 5,600
  [{ minutes: '30', kcal: '' }, { activity: 'hiit', weightKg: null }, { errors: { kcal: 'Add your weight in Settings to get an estimate, or enter the energy.' } }],
  [{ minutes: '30', kcal: '' }, { activity: null, weightKg: 80 }, { errors: { kcal: 'Enter the energy.' } }],
])('%o', (typed, about, expected) => expect(readFigures(typed, about)).toEqual(expected));
it('estimates as the minutes are typed', () => {
  expect(estimateFor('hiit', 80, '45')).toBe(420);
  expect(estimateFor('hiit', 80, '')).toBeNull();
});

// offline-queue.test.ts
it('keeps a waiting Mark done whole across reloads, and drops one that is not well formed', () => {}); // no workoutId; minutes as text
it('queues a second change to a planned workout behind the one that waits', async () => {}); // workoutSkip then workoutDone, same plan, online
// offline-queue-actions.test.ts: add markWorkoutDoneAction and skipPlannedWorkoutAction to its `actions` table, mocking the two server modules.
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Give the queue one helper that names an action's target, used by `pending` and `targets`. The two form actions return a `ValidationError`'s fields as `errors`, and "Workout not found." or `SOMETHING_WRONG` as `errors.form`.
- [ ] **Step 4: Run** `pnpm exec vitest run src/components "src/app" --maxWorkers=4` and `pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit**: `feat(plan): actions for planned workouts, and two that wait offline`

---

### Task 8: Planning on the Week tab

**Files:**
- Create: `src/components/week/plan-parts.tsx`, `src/components/gym/effort-choice.tsx`, `src/components/workouts/planned-text.ts`, `planned-row.tsx`, `add-planned-form.tsx`, `change-planned-form.tsx`, `week-workouts.tsx`
- Modify: `src/components/week/plan-slot.tsx`, `src/components/week/day-strip.tsx`, `src/components/gym/finish-panel.tsx`, `src/app/(app)/week/page.tsx`, and the files that import `OfflineNote` or `WaitingToSync` from `plan-slot`
- Test: `src/components/workouts/planned-text.test.ts`, `e2e/week.spec.ts`

**Interfaces:**
- Consumes: Task 7's actions, `figures.ts`, `lastPlanDay`, `loadWeekWorkouts`, `listPastSessions`, `canCopyWorkouts`.
- Produces:
  ```tsx
  // plan-parts.tsx, moved unchanged from plan-slot.tsx: OfflineNote, WaitingToSync, Chip, FieldError. New, taken out of AddPlanForm:
  export function DayChips(props: { days: Day[]; ticked: (day: Day) => boolean; error?: string }): JSX.Element;
  // effort-choice.tsx, taken out of FinishPanel
  export function EffortChoice(props: { hard: boolean; onChange: (hard: boolean) => void }): JSX.Element;
  // planned-text.ts
  export function burnText(w: { minutes: number; kcal: number | null; isEstimate: boolean }, unit: EnergyUnit): string;
  export function alsoDoneText(workouts: { name: string; minutes: number }[]): string | null;
  // planned-row.tsx: a list item; Task 9 adds doing it
  export function PlannedRow(props: { item: PlannedWorkoutView; unit: EnergyUnit; today: Day }): JSX.Element;
  // week-workouts.tsx
  export function WorkoutsPanel(props: { workouts: DayWorkouts; pastSessions: PastSession[]; days: Day[]; weightKg: number; unit: EnergyUnit; today: Day }): JSX.Element;
  export function CopyWorkoutsButton(props: { weekStart: Day }): JSX.Element;
  // day-strip.tsx: StripDay gains `workout: boolean`
  ```

- [ ] **Step 1: Write the failing unit tests**

```ts
expect(burnText({ minutes: 60, kcal: 380, isEstimate: true }, 'kcal')).toBe('60 min · about 380 kcal');
expect(burnText({ minutes: 60, kcal: 512, isEstimate: false }, 'kcal')).toBe('60 min · 512 kcal');
expect(burnText({ minutes: 60, kcal: 380, isEstimate: true }, 'kj')).toBe('60 min · about 1,590 kJ');
expect(burnText({ minutes: 60, kcal: null, isEstimate: true }, 'kcal')).toBe('60 min');
expect(alsoDoneText([{ name: 'Walking', minutes: 40 }, { name: 'Yoga', minutes: 30 }])).toBe('Also done: Walking, 40 min; Yoga, 30 min');
expect(alsoDoneText([])).toBeNull();
```

- [ ] **Step 2: Move the shared parts,** with no change in behaviour. Run `pnpm exec tsc --noEmit` and `pnpm exec vitest run src/components --maxWorkers=4`. Expected: only the new wording test fails.

- [ ] **Step 3: Build the panel**

- `WorkoutsPanel`: a region named "Workouts" after the meal times, outside the "Build a meal first" branch. "+" is labelled "Add a workout", shows when the day is today or later, and is disabled offline. With nothing to list it says "Nothing planned."
- `AddPlannedForm` (a form named "Add a workout"): one select, "Workout", with the past session names in a group "Gym sessions", then "New gym session", the 24 in a group "Activities", then "Something else". It holds what is typed in state and sends an object. Choosing a past session fills in its minutes and effort, and its burn if typed. Name shows for a new session and something else, and as optional for an activity. Effort shows for gym sessions. A blank burn shows `estimateFor` as `about 280`. `DayChips` gets today and later days only, with the open day ticked. Check with `readFigures` before sending; server errors go under their fields.
- `PlannedRow`: name, `burnText`, and a chip for "Skipped", "Done" or "Not done" (planned, on a day gone by). ⋯ is labelled `More for ${name}` and opens Change, Skip and Remove. Skip goes through `sendOrQueue`; the others need a connection. A skipped row shows Undo in place of ⋯.
- `ChangePlannedForm`: "Day" (a date input from today to `lastPlanDay`, also accepting the day it is on), "Minutes", "Burnt (kcal)", filled in as section 4.3 says.
- `DayStrip`: a small `RunIcon` in the corner of a day with `workout`, hidden from screen readers, and ", workout" at the end of the link's label.
- The buttons read "Copy last week's meals" and "Copy last week's workouts". Show the second when `canCopyWorkouts` is true.

- [ ] **Step 4: Add the e2e tests,** in `e2e/week.spec.ts`. Give the existing test's button its new name.

1. `plans workouts on two days, changes one, and copies the week`, in next week: with a past session made through `/gym` first, choosing it fills in its minutes. Plan it on Monday and Wednesday, and HIIT for 30 minutes on Monday. Check: the estimate shows before saving; both rows are there; Monday's label in the strip ends in "workout"; the strip shows "With your planned workouts". Change HIIT to 45 minutes and Tuesday: the estimate rises and it moves. Go one week on: "Copy last week's workouts" gives three workouts on the same weekdays, and the button goes. Remove everything in both weeks: the forecast line goes. Delete the session.
2. `skips a workout ahead of time and undoes it`: "Skipped", no mark in the strip and no forecast line; Undo brings all three back.
3. `keeps what was typed when a planned workout is refused`: "Something else" with no burn shows the message under the field and keeps the name and the ticked days.
4. In `disables planning while offline`: "Add a workout" is disabled too.

- [ ] **Step 5: Run** `pnpm exec vitest run src/components --maxWorkers=4`, `pnpm exec tsc --noEmit` and `pnpm lint`, then `pnpm e2e e2e/week.spec.ts e2e/today.spec.ts e2e/shop.spec.ts`. Expected: PASS. Look at the panel, the open form and the day row at 360 px in a screenshot, against `DESIGN.md`.
- [ ] **Step 6: Commit**: `feat(week): plan workouts like meals`

---

### Task 9: Doing a planned workout

**Files:**
- Create: `src/components/workouts/row-state.ts`, `mark-done-form.tsx`, `planned-today.tsx`
- Modify: `src/components/workouts/planned-row.tsx`, `src/components/entry-forms.tsx`, `src/app/(app)/today/page.tsx`
- Test: `src/components/workouts/row-state.test.ts`, `e2e/planned-workouts.spec.ts`

**Interfaces:**
- Consumes: `GymLink` with `plan`, `useGym`, the queue's `workoutDone` and `workoutSkip`, `readFigures`.
- Produces:
  ```ts
  export type RowState =
    | { kind: 'done' } | { kind: 'inProgress' } | { kind: 'sending' } | { kind: 'refused'; sessionId: string }
    | { kind: 'queued' } | { kind: 'skipped' }
    | { kind: 'open'; missed: boolean; action: 'start' | 'log' | 'markDone' | null };
  export function rowState(item: PlannedWorkoutView, today: Day, gym: Pick<GymState, 'draft' | 'waiting'> | null, queued: boolean): RowState;
  // entry-forms.tsx, taken out of WorkoutRow: the panel that edits or deletes a workout
  export function WorkoutEditor(props: { entry: WorkoutEntry; onClose: () => void }): JSX.Element;
  export function PlannedWorkouts(props: { items: PlannedWorkoutView[]; unit: EnergyUnit; today: Day; offlineNote: boolean }): JSX.Element | null;
  ```

- [ ] **Step 1: Write the failing tests for `rowState`**

One case each: a gym plan today is `start`, yesterday `log` and missed, tomorrow no action; an activity today is `markDone`, yesterday `markDone` and missed, tomorrow no action. A draft with its `plannedId` is `inProgress`; a waiting session is `sending`; a refused one is `refused` with the session's id. `queued` comes before `skipped`. Done comes before everything. A session in progress wins over a skip. A draft from another plan, and `gym: null` (the server render), change nothing.

- [ ] **Step 2: Run them, implement, run them again.** Expected: FAIL, then PASS.

- [ ] **Step 3: Finish the row and add the Today panel**

- `start` and `log` are `GymLink`s labelled `Start Legs` and `Log Legs`; `log` carries the day. `markDone` is a button labelled `Mark done: HIIT` that opens `MarkDoneForm` in place.
- `MarkDoneForm` (a form named `Mark ${name} done`): "Minutes" and "Burnt (kcal)" as section 5.3 says, checked with `readFigures`. It makes `workoutId` once per opening, so a second tap sends the same one, and goes through `sendOrQueue`.
- ⋯ on a gym plan for today or a day gone by also has "Mark done without sets", which opens the same form.
- "In progress" and "Waiting to send" are chips with no buttons. `refused` reads "Couldn't be sent" with a Fix `GymLink`. `queued` shows `WaitingToSync`.
- Done: the real workout's `burnText`. A tap opens `/gym/<id>` for a session and `WorkoutEditor` in place for any other. Undo shows for `marked` and `matched` only.
- `PlannedWorkouts`: a region named "Planned workouts" straight after `PlannedMeals`, nothing when empty. `offlineNote` is true only when no planned meals show, so the note appears once. Today loads the day through `loadWeekWorkouts`, on a day gone by too, whatever the planning window.

- [ ] **Step 4: Add `e2e/planned-workouts.spec.ts`.** Plan for today through the Week tab at the start of each test.

1. `a planned session is started, finished and ticked off`: Start opens the session with last time's sets, and no list. The address is `/gym`. Reload: the same session. Back on Today the row says "In progress". Rename it and finish: the row says "Done" with the real minutes, has no Undo, and opens the session. Delete the session: Start is back.
2. `a started session that was discarded does not come back`: discard, reload, then Back and Forward: the start list each time, and Today's row has Start.
3. `another session in progress has to be finished first`: "Finish or discard X first." with Continue; after a reload the session in progress shows, and its plan is untouched.
4. `a workout is marked done with its own figures, and undone`: 45 for 30 minutes; one entry of 45 min under Today's entries; Undo removes the entry and brings Mark done back.
5. `a workout logged from Add workout ticks off its plan, and Undo keeps it`.
6. `a planned session is marked done without sets`: an ordinary "Legs" entry that opens the workout form, not a session.
7. `Progress counts a planned workout only once it is done`: the Consistency count does not move on planning, and goes up by one on Mark done.

- [ ] **Step 5: Run** the unit tests in `src/components`, `pnpm exec tsc --noEmit` and `pnpm lint`, then `pnpm e2e e2e/planned-workouts.spec.ts e2e/today.spec.ts e2e/gym.spec.ts e2e/week.spec.ts`. Expected: PASS. Look at the panel at 360 px in each state in a screenshot.
- [ ] **Step 6: Commit**: `feat(today): start, mark done and undo a planned workout`

---

### Task 10: Without a connection, and the whole suite

**Files:**
- Modify: `e2e/pwa.spec.ts`, `docs/superpowers/specs/2026-12-28-lifeos-workout-planning-design.md`

- [ ] **Step 1: Add the PWA tests,** using the helpers already in the file

1. `a planned session is started and finished offline, and ticks off its plan once sent`: plan a session of a name done before, for today; load `/gym` and Today for offline; go offline; Start opens with the last sets; finish; Today's row says "Waiting to send". Close the page, open Today again offline: still waiting. Go online: "Done", and one entry.
2. `a planned workout is marked done offline, and counted once`: Mark done offline with 45 minutes; the row says it is waiting, after a reload too; a wrong figure is refused on the phone first. Go online: "Done", with one entry of 45 min.
3. `a workout marked done offline is saved though its plan has gone`: mark done on one page offline, and remove the plan by its row's Remove in a second browser context that is online. Reconnect: the entry is there and the planned row is not.
4. `a planned workout is skipped offline`: "Skipped" once connected.

If a test fails, fix the cause in the app. The service worker should need no change; if one proves necessary, bump `CACHE` and say so in the report.

- [ ] **Step 2: Run everything**

Run together: `pnpm test --maxWorkers=4`, `pnpm exec tsc --noEmit`, `pnpm lint`. Then `pnpm e2e`, then `pnpm e2e:pwa`. Expected: all PASS. Report any failure by name, including one from before this branch.

- [ ] **Step 3: Check the migration against live data's shape.** On a throwaway PGlite folder, migrate to 0012, add a user with a workout and a gym session, then apply 0013. Expected: both rows are still there with a null plan, and `addWorkout` works.
- [ ] **Step 4: Update the design** wherever the build settled something differently, including the eight points above.
- [ ] **Step 5: Commit**: `test(pwa): planned workouts without a connection`

After this, the whole-branch review. Merging to main and pushing are the owner's to approve. The owner's phone check covers: planning a week, Start in the gym on weak signal, Mark done offline, and the Consistency panel.
