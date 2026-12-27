# Gym sessions and strength bests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Log a whole weights session set by set on the phone, with last time's figures and new bests shown as you go, saved on Finish as one workout.

**Architecture:** Pure rules in `src/domain` decide bests and fold sessions into a `GymBook` (sessions to copy, last sets and bests per exercise). The server folds every saved session; the phone folds its waiting sessions onto the server's book with the same function, so both give the same answers. The session in progress and the waiting sessions live in `localStorage` behind one store. A finished session is saved in one transaction as an ordinary `manual_workout` plus its sets, so the forecast needs no change.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-lifeos-gym-sessions-design.md`. Read it before any task; section numbers below refer to it.

## Global Constraints

- Work in the worktree `.worktrees/gym-sessions` on branch `gym-sessions`. Never touch the parent checkout: another session uses it. Paths below are relative to `apps/web`; run commands from there. Run `pnpm install` once first.
- Do not change `src/domain/forecast.ts`, `src/server/week.ts`, `src/server/profile.ts` or the `profile` table (the goal planner branch does).
- Weight 0 to 500 kg, comma or point, through `typedNumber`; fields are `type="text" inputMode="decimal"`. Reps are a whole number from 1 to 200, `inputMode="numeric"`.
- Limits: 50 exercises a session, 50 sets an exercise, exercise name 100 characters, session name 200, minutes 1 to 1,440, kcal 0 to 5,000. An exercise appears once in a session.
- A session's day is today or earlier. Days roll over at 04:00 through `logDayFor`.
- An estimated figure always carries the word "estimated". "New best" is always words, never colour alone.
- Copy: South African English, no em or en dashes. Tap targets at least 44 px (`min-h-11`). Build from `src/components/ui.ts` and `DESIGN.md`.
- Every action calls `requireOwner()`; every query is scoped by `userId`. Unexpected errors go through `logUnexpected` and return `SOMETHING_WRONG`.
- Migration: the next free number, 0010 now. If main has gained one by merge time, delete ours and generate it again.
- If port 3100 or 3200 is taken, change it in `e2e/test-owner.ts` for the run and do not commit that.
- e2e specs share one database: each test deletes the sessions it makes.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Weak signal in the gym, not none: opening the session screen must fall back to the saved copy after 4 seconds, not hang. (Task 9)
2. The app closes between Finish being saved and the session in progress being cleared: one session, not two. (Task 5)
3. Signed out when a waiting session is sent: it stays waiting, with nothing lost. (Task 5)
4. A session on the phone that cannot be read, such as one from an older version: the screen still opens, says so, and keeps the stored text. (Task 5)
5. The same new exercise added in two waiting sessions, or one renamed on the server before they arrive: one exercise, no refusal. (Task 3)

## File map

| File | Responsibility |
|---|---|
| `src/domain/strength.ts` | What counts as a best |
| `src/domain/strength-text.ts` | How sets and bests read |
| `src/domain/starter-exercises.ts` | The built-in list |
| `src/domain/gym-book.ts` | Types for sessions and the book; the fold |
| `src/server/exercises.ts` | Find, create, rename; earlier bests |
| `src/server/gym-sessions.ts` | Save, change, delete, read one session |
| `src/server/gym-book.ts` | Read the book, the Strength list, one exercise |
| `src/components/gym/draft.ts` | The session being edited, as a reducer |
| `src/components/gym/gym-store.ts` | What the phone keeps |
| `src/components/gym/gym-sync.tsx` | Sending, and the hook screens use |
| `src/components/gym/*.tsx` | Screens |
| `src/app/(app)/gym/**`, `src/app/(app)/progress/exercises/**` | Routes and actions |

---

### Task 1: What counts as a best

**Files:**
- Create: `src/domain/strength.ts`, `src/domain/strength-text.ts`
- Test: `src/domain/strength.test.ts`, `src/domain/strength-text.test.ts`

**Interfaces:**
- Produces, in `strength.ts` (no imports except the `Day` type, so the schema can import it by relative path):
  ```ts
  export const EXERCISE_KINDS = ['weighted', 'bodyweight'] as const;
  export type ExerciseKind = (typeof EXERCISE_KINDS)[number];
  export type SetFigures = { weightKg: number | null; reps: number }; // bodyweight: the added weight
  export type BestKind = 'tested' | 'estimated' | 'heaviest' | 'reps' | 'added';
  export type Best = { value: number; set: SetFigures; day: Day };
  export type Bests = Partial<Record<BestKind, Best>>;
  export function estimatedMax(set: SetFigures): number | null;
  export function bestsOf(kind: ExerciseKind, sets: { set: SetFigures; day: Day }[]): Bests;
  export function mergeBests(a: Bests, b: Bests): Bests;
  export function mainBest(kind: ExerciseKind, bests: Bests): { kind: BestKind; best: Best } | null;
  /** One mark per set, in order. Null entries are sets not ticked. */
  export function newBestMarks(kind: ExerciseKind, before: Bests, sets: (SetFigures | null)[]): (BestKind | null)[];
  ```
- Produces, in `strength-text.ts`:
  ```ts
  export function setsText(kind: ExerciseKind, sets: SetFigures[]): string;
  export function bestText(kind: BestKind, best: Best): { figure: string; label: string };
  export const NEW_BEST_NAMES: Record<BestKind, string>; // tested "1 rep max", estimated "estimated 1 rep max", heaviest "heaviest set", reps "most reps", added "heaviest added weight"
  ```

- [ ] **Step 1: Write the failing tests**

```ts
const D = '2026-12-14';
const s = (weightKg: number | null, reps: number) => ({ weightKg, reps });
const of = (kind: ExerciseKind, ...sets: SetFigures[]) => bestsOf(kind, sets.map((set) => ({ set, day: D })));

it('estimates from 2 to 10 reps only', () => {
  expect(estimatedMax(s(80, 5))).toBeCloseTo(93.333, 3);
  expect(estimatedMax(s(60, 10))).toBeCloseTo(80, 6);
  expect(estimatedMax(s(60, 11))).toBeNull();
  expect(estimatedMax(s(100, 1))).toBeNull();
});

it('finds each best, and none at 0 kg', () => {
  const b = of('weighted', s(80, 5), s(85, 1), s(80, 8), s(50, 15));
  expect(b.tested?.value).toBe(85);
  expect(b.estimated?.set).toEqual(s(80, 8));
  expect(b.heaviest?.set).toEqual(s(85, 1));
  expect(of('weighted', s(0, 5))).toEqual({});
  expect(of('bodyweight', s(null, 12), s(10, 5))).toMatchObject({ reps: { value: 12 }, added: { value: 10, set: s(10, 5) } });
  expect(of('bodyweight', s(null, 12)).added).toBeUndefined();
});

it('keeps the earliest day of a tie, and the most reps at the heaviest weight', () => {
  const b = bestsOf('weighted', [{ set: s(80, 3), day: '2026-12-20' }, { set: s(80, 5), day: '2026-12-21' }, { set: s(80, 5), day: '2026-12-14' }]);
  expect(b.heaviest).toEqual({ value: 80, set: s(80, 5), day: '2026-12-14' });
});

it.each([
  [[s(80, 5), s(85, 1)], 'estimated'],
  [[s(80, 5), s(95, 1)], 'tested'],
  [[s(50, 15)], 'heaviest'],
] as const)('main figure', (sets, kind) => expect(mainBest('weighted', of('weighted', ...sets))?.kind).toBe(kind));

describe('newBestMarks', () => {
  const before = of('weighted', s(80, 5)); // estimated 93.33, heaviest 80, no tested
  it.each([
    [s(80, 5), null], // a tie
    [s(82.5, 5), 'estimated'], // beats heaviest too; the estimate is named first
    [s(72, 9), null], // 93.6: under half a kilo more
    [s(90, 1), 'heaviest'], // no earlier single to beat
    [s(60, 1), null],
  ] as const)('%o', (set, mark) => expect(newBestMarks('weighted', before, [set])).toEqual([mark]));

  it('names a tested max once there is an earlier single', () =>
    expect(newBestMarks('weighted', of('weighted', s(85, 1)), [s(90, 1)])).toEqual(['tested']));
  it('compares with ticked sets above it in the same session', () =>
    expect(newBestMarks('weighted', before, [s(85, 5), null, s(82.5, 5), s(87.5, 5)])).toEqual(['estimated', null, null, 'estimated']));
  it('marks nothing when there was nothing before the session', () =>
    expect(newBestMarks('weighted', {}, [s(80, 5), s(90, 5)])).toEqual([null, null]));
  it('counts bodyweight reps first, then added weight', () => {
    const b = of('bodyweight', s(null, 9), s(5, 3));
    expect(newBestMarks('bodyweight', b, [s(10, 10), s(12.5, 2), s(null, 10)])).toEqual(['reps', 'added', null]);
  });
});
```

`strength-text.test.ts`:

| Input | Text |
|---|---|
| `setsText('weighted', [80x5, 80x5, 80x4])` | `80 kg x 5, 5, 4` |
| `setsText('weighted', [80x5, 82.5x5, 82.5x4])` | `80 kg x 5, 82.5 kg x 5, 4` |
| `setsText('bodyweight', [9, 8, 6])` | `9, 8, 6` |
| `setsText('bodyweight', [9, +10x5, +10x4])` | `9, +10 kg x 5, 4` |
| `bestText('estimated', 93.33)` | figure `93.5 kg`, label `estimated 1 rep max` |
| `bestText('tested', 95)` | `95 kg`, `tested 1 rep max` |
| `bestText('heaviest', 85x3)` | `85 kg`, `heaviest set, 3 reps` (`1 rep` for one) |
| `bestText('reps', 12)` | `12 reps`, `in one set` |
| `bestText('added', 10x5)` | `+10 kg`, `heaviest added weight, 5 reps` |

- [ ] **Step 2: Run them.** `pnpm vitest run src/domain/strength` Expected: FAIL, modules not found.
- [ ] **Step 3: Implement both files.** Estimate is `weightKg * (1 + reps / 30)`. A best needs a value over 0. `newBestMarks` starts from `before`, needs `before[kind]` to exist for a kind to be marked, folds each ticked set in as it goes, and asks for `value > standing` (estimated: at least 0.5 over, unrounded). Order of naming: tested, estimated, heaviest; reps, added.
- [ ] **Step 4: Run them.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(gym): rules for strength bests`

---

### Task 2: The book: sessions to copy, last sets and bests

**Files:**
- Create: `src/domain/gym-book.ts`, `src/domain/starter-exercises.ts`
- Test: `src/domain/gym-book.test.ts`

**Interfaces:**
- Consumes: Task 1; `normaliseName` from `src/domain/nutrition.ts`.
- Produces, in `gym-book.ts` (everything is plain JSON):
  ```ts
  export type GymExercise = { id: string; name: string; kind: ExerciseKind };
  export type SessionExercise = { exercise: GymExercise; sets: SetFigures[] };
  export type SessionRecord = { id: string; name: string; day: Day; startedAt: string; exercises: SessionExercise[] };
  export type FinishedSession = SessionRecord & { minutes: number; hard: boolean; kcal?: number }; // kcal left out: estimate
  export type EarlierBest = { exercise: GymExercise; set: SetFigures; day: Day };
  export type BookExercise = GymExercise & { last: { day: Day; startedAt: string; sets: SetFigures[] } | null; bests: Bests };
  export type GymBook = { upTo: Day; starts: SessionRecord[]; exercises: BookExercise[] };
  export const DEFAULT_SESSION_NAME = 'Gym session';
  export function emptyBook(upTo: Day, exercises?: GymExercise[]): GymBook;
  export function addSession(book: GymBook, session: SessionRecord): GymBook;
  export function addEarlierBest(book: GymBook, best: EarlierBest): GymBook;
  export function findExercise(book: GymBook, name: string): BookExercise | undefined;
  ```
- Produces, in `starter-exercises.ts`: `STARTER_EXERCISES: { name: string; kind: ExerciseKind }[]`, with
  - weighted: Bench press, Incline bench press, Dumbbell bench press, Incline dumbbell press, Chest fly, Cable crossover, Overhead press, Dumbbell shoulder press, Lateral raise, Rear delt fly, Face pull, Shrug, Back squat, Front squat, Goblet squat, Leg press, Leg extension, Leg curl, Walking lunge, Bulgarian split squat, Hip thrust, Calf raise, Deadlift, Romanian deadlift, Sumo deadlift, Kettlebell swing, Barbell row, Dumbbell row, Seated cable row, Lat pulldown, Barbell curl, Dumbbell curl, Hammer curl, Tricep pushdown, Skull crusher, Assisted pull-up;
  - bodyweight: Pull-up, Chin-up, Dip, Push-up, Sit-up, Hanging leg raise.

- [ ] **Step 1: Write the failing tests**

One test per line, using a helper `session(id, name, day, time, exercises)`:

- `starts` holds one session per name, latest first; "Chest" and " chest " are the same name and the later one's spelling shows.
- `last` and `starts` go by day, then `startedAt`: folding `[Mon, Wed, Fri]` in all six orders gives deep-equal books.
- `last` comes from any session name, and an earlier best never sets `last`.
- A session with `day > book.upTo` returns the same book object.
- An exercise is matched by id first, then by `normaliseName(name)`: two sessions that each made "Hack squat" with different ids give one book exercise, holding both sessions' bests, with the first id seen.
- A session exercise whose id is known under a new name ("Bench" renamed "Bench press" in the book) keeps the book's name.
- `exercises` are ordered by `last` (latest first), then those never used by name.
- `STARTER_EXERCISES` has no two names equal under `normaliseName`.

- [ ] **Step 2: Run them.** `pnpm vitest run src/domain/gym-book.test.ts` Expected: FAIL, module not found.
- [ ] **Step 3: Implement both files.** `addSession` replaces a start or a `last` only when the new one is later or equal, and merges bests with `mergeBests`, which is what makes the order irrelevant.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(gym): fold sessions into last sets and bests`

---

### Task 3: Saving a session

**Files:**
- Modify: `src/db/schema.ts` (tables, and add them to the `schema` object), `src/server/workouts.ts`
- Create: `drizzle/0010_gym_sessions.sql` (generated), `src/server/exercises.ts`, `src/server/gym-sessions.ts`
- Test: `src/server/gym-sessions.test.ts`, `src/server/workouts.test.ts`

**Interfaces:**
- Consumes: Task 2 types.
- Produces, tables:
  - `exerciseKindEnum` = `pgEnum('exercise_kind', EXERCISE_KINDS)`.
  - `exercise`: id, userId, name, normName, kind, createdAt; unique (userId, normName).
  - `gymSession`: id (uuid primary key, sent by the phone), userId, workoutId (not null, unique, references `manualWorkout.id`, cascade), startedAt timestamptz, createdAt. **Name, day, minutes, activity and kcal live only on `manual_workout`.**
  - `gymSet`: id, sessionId (cascade), exerciseId (cascade), exercisePosition int, position int, weightKg double nullable, reps int; indexes on sessionId and exerciseId.
  - `earlierBest`: id, userId, exerciseId (cascade), weightKg double nullable, reps int, day date, createdAt; index on exerciseId.
- Produces, in `exercises.ts`: `ensureExercise(db: Db, userId: string, e: GymExercise): Promise<GymExercise>` (by id, then by normalised name, else inserts with `e.id`; an existing row's name and kind win).
- Produces, in `gym-sessions.ts`:
  ```ts
  export type SavedSession = { id: string; day: Day; kcal: number; isEstimate: boolean };
  export function saveGymSession(db: Db, userId: string, input: FinishedSession, now: Date): Promise<SavedSession>;
  export function updateGymSession(db: Db, userId: string, input: FinishedSession, now: Date): Promise<SavedSession>;
  export function deleteGymSession(db: Db, userId: string, id: string): Promise<void>;
  export function getGymSession(db: Db, userId: string, id: string): Promise<FinishedSession & { savedKcal: number }>;
  ```
- Produces, in `workouts.ts`: `prepare` is exported as `prepareWorkout`; `listWorkouts` rows gain `gymSessionId: string | null` (left join).

- [ ] **Step 1: Write the failing tests** in `gym-sessions.test.ts`, with `now = 2026-12-16T13:00:00Z`, a profile start weight of 80 kg and a builder `finished(over)`: "Chest", day `2026-12-16`, 60 minutes, Bench press 80x5 and 82.5x5, Pull-up 9.

- Saves one workout (name "Chest", 60 minutes, activity `weights`, `isEstimate` true, kcal 280) and three sets; `getGymSession` returns the exercises and sets in the order sent.
- `hard: true` uses `weights-hard` (480 kcal). A typed `kcal: 300` is kept with `isEstimate` false, and `getGymSession().kcal` is then 300; for an estimate it is undefined and `savedKcal` is 280.
- A session named "Weights" keeps that name when hard (no label following).
- A blank name is saved as "Gym session".
- Saving the same id twice, one after the other and with `Promise.all`, gives the same result and one workout.
- A failure part way (a second exercise with no weight) leaves no workout, session or exercise behind.
- Two sessions that each bring "Hack squat" with different ids give one exercise row. An exercise renamed to "Flat bench" in the database, then sent by id as "Bench press", goes to the renamed row.
- Sending an exercise as weighted when the owner's is bodyweight saves the weight as added weight.
- Refusals are `ValidationError`s with these messages: no exercises, "Tick at least one set."; weight 501, "Weight must be from 0 to 500 kg."; reps 0 or 2.5, "Reps must be a whole number from 1 to 200."; weighted with no weight, "Enter a weight for Bench press."; the same exercise twice, "Bench press is in the session twice."; day `2026-12-17`, "Choose today or an earlier day."; no weight known and no kcal, the existing message from `prepareWorkout`.
- `updateGymSession` replaces the sets, the day and the workout's figures and keeps the workout's id.
- `deleteGymSession`, and `deleteWorkout` on its workout, each remove the workout, the session and its sets, and keep the exercise.
- Another user gets `NotFoundError` from get, update and delete, and a `ValidationError` from a save that reuses the id, with nothing changed.

In `workouts.test.ts`: `listWorkouts` gives `gymSessionId` for a session's workout and null for others.

- [ ] **Step 2: Run them.** `pnpm vitest run src/server/gym-sessions.test.ts` Expected: FAIL, module not found.
- [ ] **Step 3: Add the tables and generate the migration.** `pnpm db:generate --name gym_sessions` Expected: one new SQL file with four `CREATE TABLE`s, one `CREATE TYPE` and no change to an existing table.
- [ ] **Step 4: Implement the two server files.** Each write is one `db.transaction`. A repeated save returns the stored session; a unique violation (`isUniqueViolation`) from a save in flight is read back the same way after the transaction ends. After `prepareWorkout`, set the row's `name` to the session's own name.
- [ ] **Step 5: Run the tests.** `pnpm vitest run src/server src/db` Expected: PASS.
- [ ] **Step 6: Commit.** `feat(gym): save a session with its sets as one workout`

---

### Task 4: Reading the book, bests and one exercise

**Files:**
- Create: `src/server/gym-book.ts`
- Modify: `src/server/exercises.ts`
- Test: `src/server/gym-book.test.ts`, `src/server/exercises.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces, in `gym-book.ts`:
  ```ts
  export function loadGymBook(db: Db, userId: string, upTo: Day): Promise<GymBook>;
  export type StrengthRow = { id: string; name: string; kind: ExerciseKind; main: { kind: BestKind; best: Best } };
  export function listStrength(db: Db, userId: string, today: Day): Promise<StrengthRow[]>;
  export type ExercisePage = {
    exercise: GymExercise; kindFixed: boolean; bests: Bests;
    trend: { day: Day; value: number }[]; trendKind: BestKind | null;
    sessions: { id: string; name: string; day: Day; sets: SetFigures[] }[]; // latest first
    earlier: { id: string; set: SetFigures; day: Day }[];
  };
  export function loadExercise(db: Db, userId: string, id: string, today: Day): Promise<ExercisePage>;
  ```
- Produces, in `exercises.ts`:
  ```ts
  export function openExercise(db: Db, userId: string, e: { name: string; kind: ExerciseKind }): Promise<string>; // id, created if new
  export function updateExercise(db: Db, userId: string, id: string, e: { name: string; kind: ExerciseKind }): Promise<void>;
  export function addEarlierBest(db: Db, userId: string, exerciseId: string, b: { weightKg: number | null; reps: number; day: Day }, now: Date): Promise<void>;
  export function deleteEarlierBest(db: Db, userId: string, id: string): Promise<void>;
  ```

- [ ] **Step 1: Write the failing tests**

- `loadGymBook` equals folding the saved sessions and earlier bests through Task 2 by hand, and includes exercises with no sets. With `upTo` a Tuesday, a Friday session is in neither `starts`, `last` nor `bests`.
- Moving a session to another day with `updateGymSession` moves `last`; deleting it removes its best.
- `listStrength` lists latest first by the later of the last session's day and the newest earlier best's day, and includes an exercise with only an earlier best.
- `loadExercise` trend has one point a day (that day's highest). For a weighted exercise it uses each day's higher of tested and estimated and leaves out days with neither, unless no day has one, when it uses heaviest and `trendKind` is `heaviest`. For bodyweight it uses reps.
- `openExercise` twice, as "Hip thrust" and " hip thrust", gives one id.
- `updateExercise` renames and history follows; a name already taken is refused with "You already have an exercise called Dip."; a change of kind is refused once there are sets or earlier bests, "This exercise has sets, so its kind can't change."
- `addEarlierBest` refuses a future day, a weight over 500, reps of 0, and a weighted one without a weight, with Task 3's messages.
- Another user gets `NotFoundError` from every function that takes an id.

- [ ] **Step 2: Run them.** `pnpm vitest run src/server/gym-book.test.ts src/server/exercises.test.ts` Expected: FAIL.
- [ ] **Step 3: Implement.** Read all of the user's sessions and sets in two queries and fold them; do no best arithmetic in SQL.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(gym): read last sets, bests and an exercise's history`

---

### Task 5: What the phone keeps, and sending it

Logic only, no screens.

**Files:**
- Create: `src/components/gym/draft.ts`, `src/components/gym/gym-store.ts`, `src/components/gym/gym-sender.ts`, `src/app/(app)/gym/actions.ts`
- Modify: `src/components/offline-queue.ts` (export `settleWithin`), `src/app/(app)/form-fields.ts` (`revalidateScreens` also covers `/gym` and `/progress` as a `'layout'`)
- Test: `src/components/gym/draft.test.ts`, `gym-store.test.ts`, `gym-sender.test.ts`, `src/app/(app)/gym/actions.test.ts`

**Interfaces:**
- Produces, in `draft.ts`:
  ```ts
  export type DraftSet = { weight: string; reps: string; doneAt: string | null }; // text as typed
  export type DraftExercise = { exercise: GymExercise; sets: DraftSet[] };
  export type Draft = { id: string; name: string; day: Day; live: boolean; startedAt: string; exercises: DraftExercise[]; book: GymBook };
  export type DraftAction =
    | { type: 'rename'; name: string }
    | { type: 'type'; exercise: number; set: number; field: 'weight' | 'reps'; text: string }
    | { type: 'tick'; exercise: number; set: number; at: string }
    | { type: 'addSet'; exercise: number } | { type: 'removeSet'; exercise: number; set: number }
    | { type: 'addExercise'; exercise: GymExercise } | { type: 'removeExercise'; exercise: number }
    | { type: 'move'; exercise: number; by: -1 | 1 };
  export function startDraft(o: { id: string; now: Date; day: Day; live: boolean; book: GymBook; copy: SessionRecord | null }): Draft;
  export function changeDraft(d: Draft, a: DraftAction): Draft;
  export function readSet(kind: ExerciseKind, s: DraftSet): { figures: SetFigures } | { errors: { weight?: string; reps?: string } };
  export function draftStatus(d: Draft): { ticked: number; unticked: number; invalid: number; minutes: number };
  export function draftMarks(d: Draft): (BestKind | null)[][];
  export function toFinished(d: Draft, f: { minutes: number; hard: boolean; kcal?: number }): FinishedSession;
  export function fromFinished(s: FinishedSession, book: GymBook): Draft; // every set ticked, for editing
  ```
- Produces, in `gym-store.ts`:
  ```ts
  export type Waiting = { session: FinishedSession; refused: string | null };
  export type GymState = {
    draft: Draft | null; waiting: Waiting[]; book: { book: GymBook; loadedAt: number } | null;
    results: Record<string, SavedSession>; // this visit only
    storageWorks: boolean; unreadable: boolean;
  };
  export type GymStore = {
    getState(): GymState; subscribe(fn: () => void): () => void; reload(): void;
    offerBook(book: GymBook, loadedAt: number): void; // keeps the later one
    start(d: Draft): boolean; // false when one is in progress
    change(a: DraftAction): void; discard(): void;
    finish(s: FinishedSession): void; correct(s: FinishedSession): void; drop(id: string): void;
    sent(saved: SavedSession, book: GymBook, loadedAt: number): void; refuse(id: string, message: string): void;
  };
  export function createGymStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): GymStore;
  export function bookFor(state: GymState, base: GymBook | null, upTo: Day): GymBook; // base or the stored book, set to upTo, waiting sessions folded in
  ```
  Keys: `lifeos-gym-draft`, `lifeos-gym-waiting`, `lifeos-gym-book`; values are `{ v: 1, ... }`.
- Produces, in `gym-sender.ts`: `createGymSender(o: { store: GymStore; send: (s: FinishedSession) => Promise<SendResult | undefined>; online: () => boolean; refresh: () => void }): { sendAll(): Promise<void> }`.
- Produces, in `gym/actions.ts`:
  ```ts
  export type SendResult = { saved: SavedSession; book: GymBook } | { refused: string } | { error: string };
  export async function sendGymSessionAction(session: FinishedSession): Promise<SendResult>;
  export async function updateGymSessionAction(session: FinishedSession): Promise<SendResult>;
  export async function deleteGymSessionAction(id: string): Promise<{ book: GymBook } | { error: string }>;
  ```

- [ ] **Step 1: Write the failing draft tests**

- Copying "Chest" gives its exercises and sets as text ("82.5", "5"), none ticked, a new id, the same name. No copy gives an empty name and no exercises.
- "82,5" reads as 82.5. For a weighted set, a blank weight gives "Enter a weight."; a blank weight on a bodyweight set is null, and so is "0".
- Ticking a set with bad figures leaves it unticked; ticking again unticks. Clearing the reps of a ticked set keeps it ticked and counts it in `invalid`.
- `addSet` copies the last set's text unticked, or adds a blank one. Adding an exercise already there (same normalised name) changes nothing. A new exercise starts with one blank set, or last time's sets when the book has them.
- `minutes` is start to the last ticked set, rounded, at least 1 and at most 1,440; ticks at 10 and 32 minutes give 32 however late Finish is.
- `draftMarks` uses `draft.book` as it was at the start.
- `toFinished` drops unticked sets and exercises left with none; a blank name becomes "Gym session"; a session started at 23:50 keeps that day when finished at 00:40.

- [ ] **Step 2: Write the failing store and sender tests**, with a Map as storage.

- A second store on the same storage reads back the draft and the waiting sessions.
- `finish` writes the waiting session before it removes the draft. A storage holding both with the same id loads with no draft and one waiting session.
- `start` with one in progress returns false and changes nothing.
- A draft or waiting list that is not valid JSON, or has another `v` or shape, loads as none with `unreadable` true, and the text is kept under the key plus `-unreadable`.
- Storage that throws on write: the state still changes in memory and `storageWorks` is false.
- `offerBook` ignores an older `loadedAt`. `bookFor` includes waiting sessions up to `upTo` even when the stored book is from an earlier day.
- Sender: sends in order; `saved` removes the session, stores the book and the result; `refused` keeps it with the message and goes on to the next; `error`, `undefined` (signed out, the page is moving to sign-in) and a throw each keep it, unmarked, and stop. Refused sessions are not sent again until corrected. Two calls to `sendAll` at once send each session once. `refresh` runs once, only if something was saved. Nothing is sent offline.

- [ ] **Step 3: Write the failing action tests**, following `today/actions.test.ts` for its mocks.

- A valid session returns `saved` and a book that holds it. A `ValidationError` returns `refused` with its first message. A database error returns `{ error: SOMETHING_WRONG }`.
- `updateGymSessionAction` for a session deleted elsewhere returns `refused`: "That session no longer exists."

- [ ] **Step 4: Run them.** `pnpm vitest run src/components/gym "src/app/(app)/gym"` Expected: FAIL, modules not found.
- [ ] **Step 5: Implement.** Read storage again before each write to the waiting list, as `createOfflineQueue` does, so two tabs do not overwrite each other. Wrap each send in `settleWithin(30_000, ...)`'s timeout.
- [ ] **Step 6: Run them, and the existing queue tests.** `pnpm vitest run src/components "src/app/(app)/gym"` Expected: PASS.
- [ ] **Step 7: Commit.** `feat(gym): keep a session on the phone and send it when finished`

---

### Task 6: The session screen

**Files:**
- Create: `src/app/(app)/gym/page.tsx`; in `src/components/gym/`: `gym-sync.tsx`, `gym-link.tsx`, `gym-screen.tsx`, `start-list.tsx`, `session-form.tsx`, `set-row.tsx`, `exercise-picker.tsx`, `finish-panel.tsx`, `session-summary.tsx`
- Modify: `src/app/(app)/layout.tsx` (mount `<GymSync />`), `src/components/quick-add.tsx`
- Test: `e2e/gym.spec.ts`

**Interfaces:**
- Consumes: Tasks 2, 4 and 5.
- Produces:
  - `useGym(): { state: GymState | null; store: GymStore; sendAll: () => void }` from `gym-sync.tsx`; `state` is null during the server render and hydration. `<GymSync />` sends on mount, on `online`, and when the page becomes visible.
  - `<GymLink day?: Day className children />`: a plain `<a href="/gym">` or `/gym?day=`. It must be a document navigation, not `next/link`, because the service worker only saves and serves those. One eslint disable for `@next/next/no-html-link-for-pages`, with that reason.
  - `<SessionForm draft onChange mode: 'live' | 'edit' onFinish onDiscard? />`, which Task 7 reuses. `edit` hides "last", "New best" and the clock and keeps the Finish panel open with its button reading "Save".

- [ ] **Step 1: Write the failing e2e test**, one test, after `setProfile`:

1. Today, Add workout, **Start a gym session**, then **Start empty**. Fill "Session name" with "Chest day".
2. **Add exercise**, search "bench", choose "Bench press". Fill "Bench press set 1 weight (kg)" with `80` and "Bench press set 1 reps" with `5`; check "Bench press set 1 done". **Add set**, change its weight to `82,5`, check it. No "New best" shows (first session).
3. Reload: both sets are still there and ticked.
4. **Add set** and leave it unticked. **Finish** shows "1 set isn't ticked and won't be saved." Set Minutes to `40`, **Save session**. The summary shows "2 sets", "40 min" and a burn in kcal.
5. **Back to Today**: the entries list "Chest day" with 40 min.
6. Start again: the row "Chest day" copies two unticked sets, with "last: 80 kg x 5, 82.5 kg x 5". Tick set 1: no "New best". Change set 2 to `85` and tick: "New best" shows. Finish: the summary names "Bench press: estimated 1 rep max".
7. Start a third, **Discard**, confirm: the start list is back. Delete both workouts on Today.

- [ ] **Step 2: Run it.** `pnpm e2e gym.spec.ts` Expected: FAIL, no "Start a gym session".
- [ ] **Step 3: Build the page and screens** to sections 4.1 to 4.4.
  - The page is `requireOwner`, then `loadGymBook(db, userId, day)`; it passes the book and `loadedAt` to `<GymScreen>`. `?day=` that is not an earlier valid day redirects to `/gym`. No bottom tabs; a Back link to Today.
  - `GymScreen` shows, in this order of priority: the summary just finished, the session in progress, the start list. It offers its book to the store, except a past day's, and starts drafts from `bookFor`.
  - A live draft's day is `logDayFor(new Date())` when Start is tapped, not the day the page was drawn.
  - Ids come from `crypto.randomUUID()`.
  - The picker lists the book's exercises, then unused starters, filtered by what is typed and without those already in the session. With no exact match it offers "Add “hack squat”" with the choices "Weighted" and "Bodyweight". Hints: "Count the bar. For dumbbells, enter the weight of one." and "Leave the weight blank unless you add some."
  - Finish says "Fix the figures marked in red first." when `invalid` is over 0, and is disabled at 0 ticked with "Tick a set to finish."
  - Before it is sent, the summary's burn reads "worked out once sent", or the typed figure, with "Waiting to send"; it changes to the saved burn from `results`.
  - When `storageWorks` is false: "This phone isn't letting LifeOS save. If the app closes, this session is lost." When `unreadable`: "A session saved on this phone couldn't be read, so it isn't shown."
- [ ] **Step 4: Run it.** `pnpm e2e gym.spec.ts` Expected: PASS. Then `pnpm lint` and `pnpm exec tsc --noEmit`, both clean.
- [ ] **Step 5: Look at it.** Screenshot the start list, a session with a new best and the Finish panel at 360 x 780. Check that nothing wraps or runs off, and that the tick is at least 44 px.
- [ ] **Step 6: Commit.** `feat(gym): log a session set by set`

---

### Task 7: On Today: in progress, waiting, editing and earlier days

**Files:**
- Create: `src/components/gym/gym-status.tsx`, `src/components/gym/edit-session.tsx`, `src/app/(app)/gym/[id]/page.tsx`
- Modify: `src/app/(app)/today/page.tsx`, `src/components/entry-forms.tsx` (`WorkoutRow`), `src/components/quick-add.tsx`, `src/components/gym/gym-screen.tsx`
- Test: `e2e/gym.spec.ts`

**Interfaces:**
- Consumes: `useGym`, `SessionForm`, `GymLink`, `getGymSession`, the update and delete actions, `listWorkouts().gymSessionId`.
- Produces: `WorkoutEntry` gains `gymSessionId: string | null`; with one, `WorkoutRow` is a link to `/gym/<id>` and has no short form.

- [ ] **Step 1: Write the failing e2e tests**

- In progress: start "Leg day", Back. Today shows "Leg day" with "Continue", which opens it with its sets.
- Edit: finish a session, tap its row, change a set to `90` and the minutes to 30, Save. The row says 30 min and opening it again shows 90. The short "Edit Leg day" form never appears. **Delete session** asks first, then the row is gone.
- Earlier day: on yesterday's view the button reads "Log a gym session". The screen names the day and shows no clock, and Finish has Minutes empty and required. Once saved, the row is on yesterday and not on today.
- One at a time: with "Leg day" in progress, yesterday's "Log a gym session" shows "Finish or discard Leg day first." and a link to it.
- Refused: with `lifeos-gym-waiting` set in `localStorage` to a session with `kcal: 9000`, Today shows its name and "Calories burned must be from 0 to 5,000 kcal." **Fix** opens it; clearing the burn and saving sends it, and the row appears.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Build to sections 4.5, 4.6 and 6.**
  - `<GymStatus />` sits above `QuickAdd` on Today and on past days, and renders nothing when there is nothing to say: the session in progress, then each waiting session as "Chest and triceps · Waiting to send", or its refusal with **Fix**.
  - Fix opens `/gym?fix=<id>`: `GymScreen` shows that waiting session in `edit` mode through `fromFinished`. The session in progress is left alone. Saving calls `correct` then `sendAll`; Delete calls `drop`, after asking.
  - `/gym/[id]` adds a Day field, uses `updateGymSessionAction` and `deleteGymSessionAction`, offers the returned book to the store, and goes to that day on Today. Without a connection its buttons are disabled and `OfflineNote` shows.
- [ ] **Step 4: Run them, with Today's own specs.** `pnpm e2e gym.spec.ts today.spec.ts` Expected: PASS.
- [ ] **Step 5: Commit.** `feat(gym): sessions on Today, corrections and earlier days`

---

### Task 8: Strength on Progress

**Files:**
- Create: `src/components/trend-line.tsx`, `src/app/(app)/progress/exercises/page.tsx`, `.../exercises/[id]/page.tsx`, `.../exercises/actions.ts`, `src/components/gym/exercise-forms.tsx`
- Modify: `src/app/(app)/progress/page.tsx`, `src/app/(app)/progress/weight-trend.tsx`
- Test: `e2e/gym.spec.ts`

**Interfaces:**
- Consumes: Task 4; `bestText`, `setsText`; `STARTER_EXERCISES`; `EntryForm` from `entry-forms.tsx`.
- Produces: `<TrendLine points={{ day, value }[]} unit: string decimals: number title: string empty: string />`, moved out of `WeightTrend`, which becomes a thin wrapper drawing exactly what it does now.

- [ ] **Step 1: Write the failing e2e tests**

- With nothing logged: Progress has a "Strength" region reading "Log a gym session and your bests show here." and an "All exercises" link.
- Earlier best: All exercises, search "deadlift", open "Deadlift". **Add an earlier best** 140 kg, 1 rep, a date last month. The page shows "140 kg" and "tested 1 rep max". Progress lists Deadlift. A session with Deadlift `145` x 1 then shows "New best" on the first ever session, and no "last". Delete the session and the earlier best: the figure goes.
- Rename "Deadlift" to "Conventional deadlift", and its history stays; renaming it "Bench press" when that exists shows "You already have an exercise called Bench press."

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Build to section 4.7.**
  - The Strength panel sits after Weight: five rows from `listStrength`, each linking to the exercise.
  - All exercises is searched with `?q=`, as My foods is. It lists the owner's exercises, then unused starters, and offers to add a name that is not there. A starter or new name goes through an action that calls `openExercise` and redirects.
  - The exercise page shows every best with its date, the trend, sessions with `setsText` (each linking to `/gym/<id>`), earlier bests with Delete, and Rename. The kind can be chosen only when `kindFixed` is false.
- [ ] **Step 4: Run them, with Progress's own spec.** `pnpm e2e gym.spec.ts progress.spec.ts` Expected: PASS, with the weight chart unchanged.
- [ ] **Step 5: Commit.** `feat(progress): strength bests and exercise history`

---

### Task 9: Working without signal

**Files:**
- Modify: `public/sw.js`, `src/app/offline/page.tsx`, `PRODUCT.md`, `e2e/pwa.spec.ts`
- Create: `src/pwa/sw.test.ts`

- [ ] **Step 1: Write the failing service worker unit tests.** Load `public/sw.js` with `node:vm` and fake `self`, `caches` and `fetch`; use fake timers.

- `/gym` online is served from the network and saved.
- `/gym` with a fetch that never settles and a saved copy: the saved copy answers after 4,000 ms. A fetch that settles at 3,000 ms wins.
- `/gym` with a fetch that never settles and no saved copy: still waiting at 10,000 ms, and the network's answer is used when it comes.
- `/today` with a slow fetch does not fall back early (unchanged).

- [ ] **Step 2: Write the failing PWA e2e tests** in `pwa.spec.ts`.

- Load `/gym` twice online, go offline, open Today, tap Add workout then Start a gym session: the start list shows, not the offline page. Log "Offline legs" with a new exercise "Hack squat" 100 x 5, and finish. The summary says "Waiting to send", and so does Today after a reload.
- Still offline, start again: "Offline legs" is in the list and "last: 100 kg x 5" shows. Discard it. Go online: "Waiting to send" goes and the workout is in the entries once. Delete it.
- A session in progress survives closing the page and opening a new one offline.

- [ ] **Step 3: Run both.** `pnpm vitest run src/pwa` and `pnpm e2e:pwa` Expected: the new tests FAIL.
- [ ] **Step 4: Change the worker.** `CACHE = 'lifeos-v5'`; add `/gym` to `READABLE_PAGES`; for `/gym` only, race the network with a 4,000 ms timer that answers from the saved copy when there is one, while the network's answer is still saved when it arrives. The offline page now says "Today, Week and Progress show what was last loaded, and you can still log a gym session. Other changes need a connection." Update the PWA test that quotes the old line.
- [ ] **Step 5: Update `PRODUCT.md`:** gym sessions and strength bests under built; planning workouts with consistency, then runs and Hyrox, under planned.
- [ ] **Step 6: Run everything.** `pnpm test`, `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm e2e`, `pnpm e2e:pwa` Expected: all pass (one PWA test skips on Mondays).
- [ ] **Step 7: Commit.** `feat(gym): sessions work without a connection`

---

## After the build

The owner's phone check, once it is live: open Start a gym session once at home so the phone saves it; log a real session, locking the phone between sets; finish it in flight mode, then reconnect; check the burn on Today and the bests on Progress; type a weight with a comma.
