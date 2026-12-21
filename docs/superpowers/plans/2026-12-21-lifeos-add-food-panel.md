# Add food panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Add food panel that fits about one screen, keeps its main buttons in view, labels every action plainly, and confirms each log in place with an Undo.

**Architecture:** The server side learns to say what it logged: the four food-log functions return the new entry's name and kcal, `EntryState` carries it as `logged`, and a new `undoLogAction` deletes one entry. The panel (`food-panel.tsx`, `typed-food.tsx`, `quick-add.tsx`) is rearranged and reports each log upward; a small `logged-note.tsx` shows it. Wording lives in a pure `logged-text.ts`.

**Tech Stack:** Next.js 16.5, React 19.3, Tailwind, TypeScript strict, Vitest, Playwright with `LIFEOS_FAKE_AI=1`, pnpm.

**Spec:** docs/superpowers/specs/2026-12-21-lifeos-add-food-panel-design.md

## Global Constraints

- Work in the worktree `.worktrees/add-food`, branch `add-food`. Other sessions use the main folder; leave it alone.
- All commands run from `apps/web`. Unit: `pnpm vitest run <file>`. Type check: `pnpm exec next typegen && pnpm exec tsc --noEmit`. Lint: `pnpm lint`. E2E: `pnpm exec playwright test <spec> e2e/profile-gate.spec.ts` (the gate spec seeds the `fresh` project and must run alongside). Playwright's phone is 360 x 780.
- No change to how food is worked out, matched or counted; no change to Add workout or Eating out; no new routes.
- All four ways in stay. Order in the panel: the "What did you eat?" box; one row with "Work it out" (primary) and a camera button reading "Photo" (accessible name "Snap a photo"); the conditional note; the disclosure "Log a saved meal" (closed by default); the disclosure "Enter kcal yourself".
- Exact copy: "Work it out" / "Working it out"; "Photo" / "Reading" while a photo is read; notes "Photos need a connection." (offline), "A photo now uses these words as a hint." (online, box not empty), none (online, box empty); saved-meal option "<name> (<energy per portion>)"; manual button "Log food"; logged note "Logged <energy>: <name>." then, on today only, the room line Today shows, then a button "Undo"; after Undo "Removed <name>."; Undo failure "Couldn't undo that right now. Delete it from today's entries instead."
- Energy always in the owner's unit via `formatEnergy` from `src/domain/energy.ts`. A kJ owner never sees kcal.
- Copy: South African English, no em or en dashes in copy or comments.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Running `next dev` with `NEXT_DIST_DIR` rewrites `apps/web/tsconfig.json`; restore it with `git checkout -- apps/web/tsconfig.json` and never commit it.

## Review Focus

1. A double tap on Undo, or Undo after the entry was already deleted from Today's entries: the second delete finds nothing and must still read as done, not as an error (Task 1 unit test).
2. A kJ owner logs food: the note reads kJ (Task 3 unit test).
3. Logging on a past day: the note says what was logged, with no room line, and the entry lands on that day (Task 3 e2e).
4. Offline: the Photo button is disabled and the note reads "Photos need a connection." (Task 2 e2e, updating `e2e/photo.spec.ts`).
5. The panel at 360 x 780: on opening, "Work it out" sits fully above the tab bar; after working out, "Log it" does too (Task 2 e2e).

---

### Task 0: Workspace

- [ ] **Step 1:** In `.worktrees/add-food/apps/web`: `pnpm install --frozen-lockfile`, then `pnpm exec next typegen`. Baseline `pnpm vitest run` passes (1000 tests at main 2fa161d). `git status --short` is clean.

### Task 1: The server says what it logged, and can undo it

**Files:**
- Modify: `src/server/food-log.ts` (`addFoodEntry`, `logRecipe`, `logTyped`, `logLabel`), `src/components/entry-state.ts`, `src/app/(app)/form-fields.ts` (`succeeded`), `src/app/(app)/today/actions.ts`
- Test: `src/server/food-log.test.ts`, `src/app/(app)/today/actions.test.ts`

**Interfaces:**
- Produces: `export type LoggedEntry = { id: string; name: string; kcal: number }` in `src/components/entry-state.ts`; `EntryState` gains `logged?: LoggedEntry`. The four server functions return `{ id: string; day: Day; name: string; kcal: number }` (name and kcal of the stored row). `addFood`, `logRecipeAction`, `logTypedAction` and `logLabelAction` return `logged` on success. `undoLogAction(id: string): Promise<{ ok: true } | { error: string }>` in `src/app/(app)/today/actions.ts`.

- [ ] **Step 1: Write the failing tests.**
  - In `food-log.test.ts`, extend one existing test per function (or add one each) so the returned value includes the stored row's `name` and `kcal`, for example `addFoodEntry` with name "Toast", value 120 kcal returns `name: 'Toast', kcal: 120`.
  - In `actions.test.ts` (it mocks `@/server/food-log`): `logTypedAction` and `logLabelAction` return `logged: { id, name, kcal }` from the mocked function's result; mock `deleteFoodEntry` and test `undoLogAction('e1')` returns `{ ok: true }` and calls `revalidatePath`; when `deleteFoodEntry` throws `NotFoundError`, it still returns `{ ok: true }`; when it throws anything else, it returns `{ error: "Couldn't undo that right now. Delete it from today's entries instead." }`.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.** `succeeded(previous, logged?)` puts `logged` on the state. `undoLogAction` calls `requireOwner`, then `deleteFoodEntry`, then `revalidateScreens()`. Logging unexpected errors follows the file's `logUnexpected` pattern.
- [ ] **Step 4:** Both files pass; full `pnpm vitest run` passes; type check and lint clean.
- [ ] **Step 5: Commit** `feat(food log): actions report what they logged, and an undo`.

### Task 2: The panel's layout, labels and scrolling

**Files:**
- Modify: `src/components/typed-food.tsx`, `src/components/food-panel.tsx`, `src/components/meal-picker.tsx`, `src/components/entry-forms.tsx` (`AddFoodForm` submit label only), `src/components/quick-add.tsx` (scrolling only), `src/components/icons.tsx` (add `CameraIcon`)
- Test: `e2e/today.spec.ts`, `e2e/photo.spec.ts`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `CameraIcon(props: IconProps)` in `icons.tsx`.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/today.spec.ts`:
  - `test('Add food opens with its main buttons in view')`: open Add food; the button "Work it out" and the button "Snap a photo" are visible, share a row (vertical centres within 2 px), and the bottom of "Work it out" is at or above the top of the `navigation` named "Main". The "Log a saved meal" disclosure is closed: the form named "Log a saved meal" is hidden.
  - `test('after working it out, Log it is in view')`: type "2 egg, 50 g bread", click "Work it out"; the bottom of "Log it" is at or above the top of the "Main" navigation.
  - `test('the photo note explains itself')`: with the box empty, neither note text is visible; after typing "half portion", "A photo now uses these words as a hint." is visible.
  - In `e2e/photo.spec.ts`, the offline test now expects "Photos need a connection." instead of "Needs a connection", and the "reads Reading the photo" test expects the visible text "Reading".
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement the layout** in `typed-food.tsx` and `food-panel.tsx` per Global Constraints: the two buttons in `grid grid-cols-2 gap-3`; the camera button shows `CameraIcon` (size 18) and "Photo", with `aria-label="Snap a photo"`; the note follows the three cases. `food-panel.tsx` wraps the saved-meal section (form, or the empty state with "Build a meal") in `<MoreDetail summary="Log a saved meal" open={false}>` and drops its separate heading. `meal-picker.tsx` options read `${r.name} (${formatEnergy(r.perPortionKcal, unit)})`. `AddFoodForm`'s submit label becomes "Log food" (its form name stays "Add food").
- [ ] **Step 4: Implement scrolling.** On opening (`quick-add.tsx`), scroll the food panel so its top sits 16 px below the top of the viewport (for example `scroll-margin-top: 1rem` and `scrollIntoView({ block: 'start' })`). After a work-out or photo result appears (`typed-food.tsx`), scroll so "Log it" sits above the fixed tab bar (for example a `scroll-margin-bottom` of the tab bar's height plus 16 px on the button row and `scrollIntoView({ block: 'nearest' })`). Respect `prefers-reduced-motion` the way the existing code does (`behavior: 'smooth'` only where it already is).
- [ ] **Step 5: Update existing e2e** that click the manual button: `today.spec.ts` lines near 36, 115 and 327 click `{ name: 'Log food' }` inside the "Add food" form. Any test that reaches the saved-meal form first opens the "Log a saved meal" disclosure (click its summary text). Change nothing else.
- [ ] **Step 6:** `pnpm exec playwright test e2e/today.spec.ts e2e/photo.spec.ts e2e/my-foods.spec.ts e2e/profile-gate.spec.ts` passes; type check and lint clean.
- [ ] **Step 7: Commit** `feat(add food): lead with type and photo, fold saved meals, keep buttons in view`.

### Task 3: The logged note with Undo

**Files:**
- Create: `src/components/logged-text.ts`, `src/components/logged-text.test.ts`, `src/components/logged-note.tsx`
- Modify: `src/components/quick-add.tsx`, `src/components/food-panel.tsx`, `src/components/typed-food.tsx`, `src/components/entry-forms.tsx` (`EntryForm`'s `onDone` receives the new state), `src/components/label-food.tsx` (log mode reports the entry), `src/app/(app)/today/page.tsx` (passes `room`)
- Test: `e2e/today.spec.ts`

**Interfaces:**
- Consumes: `LoggedEntry`, `EntryState.logged` and `undoLogAction` from Task 1.
- Produces: `loggedText(entry: LoggedEntry, unit: EnergyUnit): string` and `removedText(entry: LoggedEntry): string` in `logged-text.ts`; `LoggedNote({ entry, room, unit, onClear }: { entry: LoggedEntry; room: string | null; unit: EnergyUnit; onClear(): void })`; `QuickAdd` gains `room: string | null`; `FoodPanel` and `TypedFood` gain `onLogged(entry: LoggedEntry): void`; `EntryForm`'s `onDone` becomes `onDone?: (state: EntryState) => void`; `LogMode.onDone` becomes `onDone(entry: LoggedEntry | undefined): void`.

- [ ] **Step 1: Write the failing unit tests** in `logged-text.test.ts`:

```ts
const entry = { id: 'e1', name: '2 egg, 50 g bread', kcal: 269 };
expect(loggedText(entry, 'kcal')).toBe('Logged 269 kcal: 2 egg, 50 g bread.');
expect(loggedText(entry, 'kj')).toBe('Logged 1,125 kJ: 2 egg, 50 g bread.');
expect(loggedText({ id: 'e2', name: 'Overnight oats', kcal: 1138 }, 'kcal')).toBe('Logged 1,138 kcal: Overnight oats.');
expect(removedText(entry)).toBe('Removed 2 egg, 50 g bread.');
```

- [ ] **Step 2:** `pnpm vitest run src/components/logged-text.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `loggedText` and `removedText`.** Tests pass.
- [ ] **Step 4: The note.** `LoggedNote` renders, under the panel heading, a `role="status"` block: `loggedText` (bold), then `room` when not null, then a "Undo" button (`secondaryButton`, `min-h-11`). Undo calls `undoLogAction(entry.id)` (disabled while pending); on `{ ok: true }` the text becomes `removedText(entry)` with no button; on `{ error }` the error shows in `errorText` with the button still there. `QuickAdd` keeps `logged: LoggedEntry | null` in state, sets it from `onLogged`, clears it when the panel closes (the next `onLogged` replaces it), and passes `room` (the page's `dayHeadline(...).room` on today, `null` on a past day).
- [ ] **Step 5: Wire every way in.** Typed and photo-meal logs (`logTypedAction`), photo-label logs (`LabelFood` log mode), saved meals (`SavedMealForm`) and manual kcal (`AddFoodForm`) each call `onLogged(state.logged)` on success. A failed log calls nothing.
- [ ] **Step 6: Write the e2e tests** in `e2e/today.spec.ts`:
  - `test('a log says what it logged, with Undo')`: on today, type "2 egg, 50 g bread", Work it out, Log it; the status reads `/^Logged [\d,]+ kcal: 2 egg, 50 g bread\./` and contains "left to eat" or "Nothing left to eat"; the panel's box is empty and focusable for the next item. Click "Undo": the status reads "Removed 2 egg, 50 g bread." and the entry is gone from "Today's entries".
  - `test('a saved meal and manual kcal confirm too')`: log 300 kcal through "Enter kcal yourself" (name "Toast"); the status reads "Logged 300 kcal: Toast.". Undo it to leave the day clean.
  - `test('a past day confirms without a room line')`: open a past day with "Previous day", log 100 kcal manually (name "Apple"); the status reads "Logged 100 kcal: Apple." and does not contain "left to eat"; the entry appears in that day's entries. Undo it.
- [ ] **Step 7:** `pnpm exec playwright test e2e/today.spec.ts e2e/photo.spec.ts e2e/my-foods.spec.ts e2e/eat-out.spec.ts e2e/profile-gate.spec.ts` and `pnpm vitest run` pass; type check and lint clean.
- [ ] **Step 8: Commit** `feat(add food): say what was logged, with Undo`.
