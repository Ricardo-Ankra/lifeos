# Missed and bad days Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A past day with less than the minimum logged earns no deficit, and the owner can rate any past day As logged, Normal, Big or Blowout.

**Architecture:** One pure function decides what a past day counts as; `computeWeekForecast` calls it, so the pill, To finish, carry, Today and Progress follow without their own rules. Ratings live in a `day_rating` table, read by `build` in `server/week.ts`. A small client component on the past-day view saves a rating through a server action.

**Tech Stack:** Next.js 16, React 19, Drizzle on Postgres (PGlite in tests), zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-lifeos-missed-days-design.md`

## Global Constraints

- Work on branch `missed-days`. Paths below are relative to `apps/web`. Run commands from `apps/web`.
- Big is 500 kcal over the burn, Blowout 1,000. Both live only in `src/domain/day-rating.ts`.
- "Burn" is the whole day's burn, workouts included. "Logged" is food plus planned meals not skipped (`committed`).
- Past days only: a day is past when it is before `logDayFor(now)` (days roll over at 04:00).
- Macros, planned-meal counting and stored carry amounts do not change.
- Every energy figure shows in the owner's unit through `formatEnergy`, rounded to 10, except the amount logged, which stays exact.
- Copy: South African English, no em or en dashes, plain words. Tap targets at least 44 px (`min-h-11`).
- The migration is 0009.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A missed day rated Normal, then filled in with a full log: it still counts at the burn, so the note must say the rating is why. (Task 1)
2. A minimum the owner set above their burn, with a day logged between the two: the surplus logged must count, never "no deficit". (Task 1)
3. Rating the same day twice, or from two devices: the last one wins, with one row and no error. (Task 2)
4. Rating the Sunday of a closed week: that week changes and the current week does not. (Task 2)
5. Rating a day, then stepping to the next one: the next day shows its own rating, not the last one tapped. (Task 3)

---

### Task 1: The counting rule and its wording

The rule and the notes that describe it change together, because the current notes would be false under the new rule.

**Files:**
- Create: `src/domain/day-rating.ts`, `src/domain/day-rating.test.ts`
- Modify: `src/domain/forecast.ts`, `src/components/forecast-strip-lines.ts`, `src/components/forecast-strip.tsx` (re-exports)
- Test: `src/domain/forecast.test.ts`, `src/components/forecast-strip.test.ts`, `src/server/week.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces, in `src/domain/day-rating.ts` (no imports, so the schema can import it by relative path):
  ```ts
  export const DAY_RATINGS = ['as_logged', 'normal', 'big', 'blowout'] as const;
  export type DayRating = (typeof DAY_RATINGS)[number];
  export const OVER_BURN_KCAL = { normal: 0, big: 500, blowout: 1000 } as const;
  export const RATING_LABELS: Record<DayRating, string>; // As logged, Normal, Big, Blowout
  export type CountedDay = { intake: number; rating: DayRating; byOwner: boolean };
  export function countPastDay(d: {
    committed: number; burn: number; floorKcal: number; goalIntake: number; rating: DayRating | null;
  }): CountedDay;
  ```
- Produces, in `src/domain/forecast.ts`: `DayInput` gains `rating?: DayRating | null`; `DayResult` gains `rating: DayRating | null` (the one in force; null for today and days ahead) and `ratedByOwner: boolean`. `DayFlag` becomes `'unconfirmed' | 'assumed'`: `assumed` replaces `below-minimum` and is set only when `!byOwner && rating === 'normal'`.
- Produces, in `forecast-strip-lines.ts`: `pastDayHeadline(result: DayResult, unit: EnergyUnit): { text: string; over: boolean }`; `ratingHelp(unit: EnergyUnit): string`. Both re-exported from `forecast-strip.tsx`.

- [ ] **Step 1: Write the failing tests for `countPastDay`**

```ts
const base = { burn: 2100, floorKcal: 1750, goalIntake: 1000, rating: null };
const count = (o: Partial<Parameters<typeof countPastDay>[0]>) => countPastDay({ ...base, committed: 0, ...o });

it.each([
  // committed, rating, intake, rating in force, byOwner
  [1900, null, 1900, 'as_logged', false],
  [1750, null, 1750, 'as_logged', false],
  [1749, null, 2100, 'normal', false],
  [0, null, 2100, 'normal', false],
  [640, 'as_logged', 1750, 'as_logged', true],
  [1900, 'as_logged', 1900, 'as_logged', true],
  [640, 'normal', 2100, 'normal', true],
  [1900, 'normal', 2100, 'normal', true],
  [640, 'big', 2600, 'big', true],
  [640, 'blowout', 3100, 'blowout', true],
  [2900, 'big', 2900, 'big', true],
  [2900, 'normal', 2900, 'normal', true],
] as const)('%i logged, rated %s, counts at %i', (committed, rating, intake, inForce, byOwner) => {
  expect(count({ committed, rating })).toEqual({ intake, rating: inForce, byOwner });
});

it('counts a light day rated As logged at the goal intake when that is above the minimum', () => {
  expect(count({ committed: 640, goalIntake: 1850, rating: 'as_logged' }).intake).toBe(1850);
  // At or above the minimum it counts as logged, the same as with no rating.
  expect(count({ committed: 1800, goalIntake: 1850, rating: 'as_logged' }).intake).toBe(1800);
});

it('ignores As logged once nothing is logged', () => {
  expect(count({ committed: 0, rating: 'as_logged' })).toEqual({ intake: 2100, rating: 'normal', byOwner: false });
});

it('counts a surplus as logged when the minimum is set above the burn', () => {
  expect(count({ committed: 2300, floorKcal: 2500 })).toEqual({ intake: 2300, rating: 'as_logged', byOwner: false });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/domain/day-rating.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `src/domain/day-rating.ts`**

A log is full when `committed >= Math.min(floorKcal, burn)`. No rating, or As logged with nothing logged: full counts `committed`, else the burn as Normal, `byOwner: false`. As logged: full counts `committed`, else `Math.max(goalIntake, floorKcal)`. The other three: `Math.max(committed, burn + OVER_BURN_KCAL[rating])`.

- [ ] **Step 4: Run them and see them pass**

Run: `pnpm vitest run src/domain/day-rating.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing forecast tests**

In `forecast.test.ts`, add `rating?: Record<Day, DayRating>` to `Overrides`, passed through `week()`. Add:

```ts
describe('computeWeekForecast: missed and rated days', () => {
  const now = new Date('2026-12-16T08:00:00Z'); // Wednesday
  const MON = '2026-12-14';

  it('a missed day earns no deficit, even with a workout', () => {
    const f = computeWeekForecast(week({ now, exercise: { [MON]: [[600, 1]] } }));
    expect(f.days[0].deficit).toBe(0);
    expect(f.days[0]).toMatchObject({ rating: 'normal', ratedByOwner: false, flags: ['assumed'] });
  });

  it('a rating moves the day, the week, To finish and the shortfall', () => {
    const food = { [MON]: [1950], '2026-12-15': [1950] };
    const plain = computeWeekForecast(week({ now, floorKcal: 1900, food }));
    const rated = computeWeekForecast(week({ now, floorKcal: 1900, food, rating: { [MON]: 'blowout' } }));
    expect(rated.days[0].deficit).toBe(-1000);
    expect(rated.days[0]).toMatchObject({ committed: 1950, rating: 'blowout', ratedByOwner: true, flags: [] });
    expect(plain.soFar - rated.soFar).toBeCloseTo(2100, 6);
    expect(plain.projected - rated.projected).toBeCloseTo(2100, 6);
    // Five days at the 1,900 minimum reach 5,750 at most. The week needs 7,700 + 1,000 - 1,100.
    expect(plain.shortfall).toBe(0);
    expect(rated.shortfall).toBeCloseTo(1850, 6);
    expect(rated.floorBinds).toBe(true);
  });

  it('ignores a rating on today and on days ahead', () => {
    const f = computeWeekForecast(week({ now, rating: { '2026-12-16': 'blowout', '2026-12-17': 'blowout' } }));
    const plain = computeWeekForecast(week({ now }));
    expect(f).toEqual(plain);
    expect(f.days[2]).toMatchObject({ rating: null, ratedByOwner: false });
  });
});
```

Bring the seven existing tests the rule changes into line (found by trying the rule; no others in this file fail):

| Test | New expectation |
|---|---|
| treats an empty past day as eating at the daily target... | rename "treats an empty past day as no deficit and flags it"; intake 3050, deficit 0, flags `['assumed']` |
| shows no per-day figure when the week is closing | give Mon to Sat `[1950]` as food; expectations unchanged |
| treats a past day with only skipped planned meals as empty... | intake 3050, flags `['assumed']` |
| projects today's full day with every live planned meal... | `wanted = 4 * 1100 + (3050 - 2000)` (Mon and Tue earn nothing) |
| projects today at the daily target when only skipped meals exist | projected `5 * 1100` |
| counts a past day under the minimum at max(goal intake, minimum)... | rename "counts a past day under the minimum as no deficit"; intake 3050 at both floors, flag `assumed` |
| counts an empty past day the same way as a short one | intake 3050, flags `['assumed']` |

- [ ] **Step 6: Run them and see them fail**

Run: `pnpm vitest run src/domain/forecast.test.ts`
Expected: FAIL on the new block and the edited tests.

- [ ] **Step 7: Use `countPastDay` in `computeWeekForecast`**

Replace the past-day branch's `if (committed >= floorKcal)` block, passing `burn: fullBurn`. `unconfirmed` is flagged as before, whatever the rating. Update the `DayFlag` comment to describe `assumed`.

- [ ] **Step 8: Write the failing wording tests**

In `forecast-strip.test.ts`, replace the `below-minimum` cases in `dayFlagNotes`, `pastDayNote` and `pastWeekText` with these. `day()` takes the rating fields too; the week has burn 3,050, minimum 1,855 and goal intake 1,680 unless stated.

```ts
// dayFlagNotes: links are unchanged, first assumed day
'1 day has less than your minimum logged and counts as no deficit.'
'2 days have less than your minimum logged and count as no deficit.'

// pastDayNote: committed, rating, ratedByOwner, intake -> note
// 640, normal, false, 3050
'Only 640 kcal logged, so this day counts as no deficit.'
// 0, normal, false, 3050
'No food logged, so this day counts as no deficit.'
// 640, normal, false, 3050, in kJ
'Only 2,678 kJ logged, so this day counts as no deficit.'
// 569, as_logged, true, 1855
'Only 569 kcal logged, so it counts at your minimum (1,860).'
// 569, as_logged, true, 1950, with minimum 1,600 and goal intake 1,950
'Only 569 kcal logged, so it counts at your target (1,950).'
// 2000, normal, true, 3050 (rated, then filled in)
'You rated this day Normal, so it counts as no deficit.'
// 640, big, true, 3550
'You rated this day Big, so it counts as 500 kcal over what you burnt.'
// 640, blowout, true, 4050, in kJ
'You rated this day Blowout, so it counts as 4,180 kJ over what you burnt.'
// 3600, big, true, 3600
'You rated this day Big, but more than that is logged, so the log counts.'
// 2000, as_logged, true, 2000, no flags -> null
// 2100, as_logged, false, 2100, flags ['unconfirmed']
'Includes planned meals you haven’t confirmed.'

// pastWeekText
'Final 6,830 of 7,700 deficit (2 days counted as no deficit)'
'Final 6,830 of 7,700 deficit (1 day counted as no deficit)'
// every day committed 0, none rated by the owner
'No food logged'
// every day committed 0, one rated blowout by the owner: a final figure, not 'No food logged'
expect(pastWeekText(oneRated, 'kcal')).toMatch(/^Final .* \(6 days counted as no deficit\)$/);

// pastDayHeadline: deficit -> { text, over }
// 0 and 3   -> { text: 'No deficit', over: false }
// 1100      -> { text: '1,100 kcal deficit', over: false }
// -500      -> { text: '500 kcal over', over: true }
// -500, kJ  -> { text: '2,090 kJ over', over: true }

// ratingHelp
expect(ratingHelp('kcal')).toBe('Normal is about what you burnt. Big is 500 kcal over, Blowout 1,000 kcal over.');
expect(ratingHelp('kj')).toBe('Normal is about what you burnt. Big is 2,090 kJ over, Blowout 4,180 kJ over.');
```

In `week.test.ts`, change the flag in "skipped and not-eaten meals do not count" to `assumed`, and log 2,000 kcal on 2026-12-14 and 2026-12-15 in "writes nothing when there is nothing to carry or drop" so no day is missed.

- [ ] **Step 9: Run them and see them fail**

Run: `pnpm vitest run src/components/forecast-strip.test.ts src/server/week.test.ts`
Expected: the wording tests FAIL.

- [ ] **Step 10: Update the wording in `forecast-strip-lines.ts`**

`pastDayNote` checks in this order: assumed, As logged by the owner and below the minimum, rated by the owner, unconfirmed, null. Owner-rated Big and Blowout read their amounts from `OVER_BURN_KCAL`. "More than that is logged" means `result.committed > result.fullBurn + OVER_BURN_KCAL[rating]`. `pastWeekText` counts `assumed` days.

- [ ] **Step 11: Run everything this task touches**

Run: `pnpm vitest run src/domain src/components src/server/week.test.ts` and `pnpm tsc --noEmit`
Expected: PASS, no type errors. `grep -rn "below-minimum" src` finds nothing.

- [ ] **Step 12: Commit**

```bash
git add src && git commit -m "feat(week): a missed day counts as no deficit, not at the minimum"
```

---

### Task 2: Storing ratings and counting them

**Files:**
- Modify: `src/db/schema.ts`, `src/server/week.ts`
- Create: `drizzle/0009_day_rating.sql` (generated, with its meta files), `src/server/day-ratings.ts`, `src/server/day-ratings.test.ts`

**Interfaces:**
- Consumes: `DAY_RATINGS`, `DayRating`, `DayInput.rating` from Task 1.
- Produces, in `src/server/day-ratings.ts`:
  ```ts
  export async function setDayRating(db: Db, userId: string, input: { day: Day; rating: DayRating }, now: Date): Promise<void>;
  export async function listDayRatings(db: Db, userId: string, from: Day, to: Day): Promise<Map<Day, DayRating>>;
  ```
  Errors: `ValidationError({ day: 'Only a day gone by can be rated.' })` for today or later; `ValidationError({ rating: 'Choose one of the ratings.' })` for anything not in `DAY_RATINGS`; a malformed day through `checkDay`.

- [ ] **Step 1: Write the failing tests**

Use `setup()`, `addOtherUser` and the `fillProfile` pattern from `week.test.ts` (95 kg, minimum 1,905, burn 2,286), with `now` = `2026-12-16T13:00:00Z`.

```ts
it('keeps the last rating given to a day, in one row', async () => {
  await setDayRating(db, userId, { day: '2026-12-14', rating: 'big' }, now);
  await setDayRating(db, userId, { day: '2026-12-14', rating: 'blowout' }, now);
  expect(await db.select().from(dayRating)).toHaveLength(1);
  expect(await listDayRatings(db, userId, '2026-12-14', '2026-12-20')).toEqual(new Map([['2026-12-14', 'blowout']]));
});

it.each(['2026-12-16', '2026-12-17'])('refuses %s, which is not over', async (day) => {
  const err = await setDayRating(db, userId, { day, rating: 'big' }, now).catch((e) => e);
  expect(err).toBeInstanceOf(ValidationError);
  expect(err.fields).toEqual({ day: 'Only a day gone by can be rated.' });
});

it('still treats yesterday as today before 04:00', async () => {
  const night = new Date('2026-12-16T23:00:00Z'); // Thursday 01:00 local
  await expect(setDayRating(db, userId, { day: '2026-12-16', rating: 'big' }, night)).rejects.toBeInstanceOf(ValidationError);
});

it('refuses a rating it does not know', async () => {
  await expect(setDayRating(db, userId, { day: '2026-12-14', rating: 'huge' as DayRating }, now)).rejects.toBeInstanceOf(ValidationError);
});

it("counts the owner's rating in the week, and nobody else's", async () => {
  await fillProfile();
  await setDayRating(db, await addOtherUser(db), { day: '2026-12-14', rating: 'blowout' }, now);
  await setDayRating(db, userId, { day: '2026-12-15', rating: 'big' }, now);
  const r = await loadWeekForecast(db, userId, '2026-12-14', now);
  if (r.status !== 'ok') throw new Error('expected ok');
  expect(r.forecast.days[0].deficit).toBeCloseTo(0, 6);
  expect(r.forecast.days[1].deficit).toBeCloseTo(-500, 6);
});

it("a closed week's Sunday changes that week only", async () => {
  await fillProfile();
  const load = async (start: string) => {
    const r = await loadWeekForecast(db, userId, start, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    return r.forecast.soFar;
  };
  const [last, current] = [await load('2026-12-07'), await load('2026-12-14')];
  await setDayRating(db, userId, { day: '2026-12-13', rating: 'blowout' }, now);
  expect(await load('2026-12-07')).toBeCloseTo(last - 1000, 6);
  expect(await load('2026-12-14')).toBeCloseTo(current, 6);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run src/server/day-ratings.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Add the table and generate the migration**

`dayRatingEnum = pgEnum('day_rating_kind', DAY_RATINGS)`, imported from `'../domain/day-rating'`. Table `dayRating = pgTable('day_rating', ...)`: `userId()`, `day` as a string date, `rating`, `updatedAt` as in the other tables, primary key on `(userId, day)`.

Run: `pnpm db:generate --name day_rating`
Expected: `drizzle/0009_day_rating.sql` with one CREATE TYPE, one CREATE TABLE and the foreign key to `user` with ON DELETE cascade. Nothing else changes.

- [ ] **Step 4: Implement `day-ratings.ts` and read it in `build`**

`setDayRating` upserts on the primary key and sets `updatedAt`. In `build`, load `listDayRatings(db, userId, weekStart, weekEnd)` and pass `rating: ratings.get(day) ?? null` for each day.

- [ ] **Step 5: Run them and see them pass**

Run: `pnpm vitest run src/server/day-ratings.test.ts src/server/week.test.ts src/db` and `pnpm tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add src drizzle && git commit -m "feat(week): keep a rating for a day gone by and count it"
```

---

### Task 3: Rating a day on the past-day view

**Files:**
- Create: `src/components/day-rating.tsx`, `src/app/(app)/today/rating-actions.ts`
- Modify: `src/app/(app)/today/page.tsx` (`PastDay` and where it renders)
- Test: `e2e/today.spec.ts`

**Interfaces:**
- Consumes: `setDayRating` (Task 2); `pastDayHeadline`, `ratingHelp`, `RATING_LABELS`, `DayResult.rating` (Task 1).
- Produces:
  ```ts
  // rating-actions.ts ('use server')
  export async function rateDayAction(input: { day: string; rating: DayRating }): Promise<{ ok: true } | { error: string }>;
  // day-rating.tsx ('use client')
  export function DayRatingPicker(props: { day: Day; rating: DayRating; hasLog: boolean; unit: EnergyUnit }): ReactNode;
  ```

- [ ] **Step 1: Update the past-day e2e test and add the rating test**

In "opens a past day, and adds, edits and deletes its entries there": the headline is `No deficit`, and the two notes are `No food logged, so this day counts as no deficit.` and `Only 300 kcal logged, so this day counts as no deficit.`

```ts
test('rates a day gone by, and the day and week follow', async ({ page }) => {
  test.slow();
  await setProfile(page); // minimum 1,850
  const day = dayOffset(-20);
  await page.goto(`/today?day=${day}`);
  const total = page.getByRole('region', { name: 'Day total' });
  const rate = page.getByRole('group', { name: 'How did this day really go?' });
  const option = (name: string) => rate.getByRole('button', { name, exact: true });

  // Nothing is logged, so there is no log to go by.
  await expect(option('As logged')).toHaveCount(0);

  await option('Blowout').click();
  await expect(option('Blowout')).toHaveAttribute('aria-pressed', 'true');
  await expect(total.getByText('1,000 kcal over', { exact: true })).toBeVisible();
  await expect(total.getByText('You rated this day Blowout, so it counts as 1,000 kcal over what you burnt.')).toBeVisible();
  await expect(page.locator(`a[href="/today?day=${day}"]`).filter({ hasText: '+1,000' })).toBeVisible();

  // The next day keeps its own, automatic choice.
  await page.getByRole('link', { name: 'Next day' }).click();
  await expect(page).toHaveURL(new RegExp(`day=${dayOffset(-19)}`));
  await expect(option('Normal')).toHaveAttribute('aria-pressed', 'true');
  await expect(option('Blowout')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('link', { name: 'Previous day' }).click();

  // A light day logged in full gets its deficit back.
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Rated soup');
  await addFood.getByLabel('Energy (kcal)').fill('300');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await option('As logged').click();
  await expect(option('As logged')).toHaveAttribute('aria-pressed', 'true');
  await expect(total.getByText(/^[\d,]+ kcal deficit$/)).toBeVisible();
  await expect(total.getByText(/^Only 300 kcal logged, so it counts at your minimum \([\d,]+\)\.$/)).toBeVisible();
});

test('rating a day needs a connection', async ({ page, context }) => {
  await setProfile(page);
  await page.goto(`/today?day=${dayOffset(-21)}`);
  const rate = page.getByRole('group', { name: 'How did this day really go?' });
  await expect(rate.getByRole('button', { name: 'Big' })).toBeEnabled();
  await context.setOffline(true);
  await expect(rate.getByRole('button', { name: 'Big' })).toBeDisabled();
  await expect(rate.getByText('Rating a day needs a connection.')).toBeVisible();
  await context.setOffline(false);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm e2e e2e/today.spec.ts -g "past day|rates a day|rating a day"`
Expected: FAIL, no group named "How did this day really go?".

- [ ] **Step 3: Write `rateDayAction`**

`requireOwner`, `setDayRating` with `new Date()`, `revalidateScreens()`. A `ValidationError` returns its first message. Anything else goes to `logUnexpected('Rating a day', err)` and returns `TRY_AGAIN` from `@/components/attempt`.

- [ ] **Step 4: Write `DayRatingPicker`**

- A `role="group"` labelled by its heading, `How did this day really go?`, then the buttons, then `ratingHelp(unit)`.
- Buttons come from `DAY_RATINGS` and `RATING_LABELS`, with `aria-pressed` for the rating in force. As logged is left out when `hasLog` is false. Two columns with four buttons, three with three.
- The selected look follows the kcal and kJ switch in `settings-form.tsx` (sunken track, panel-coloured choice, `min-h-11`).
- Tapping saves with `useTransition` and `attempt(..., { error: TRY_AGAIN })`, including a tap on the choice already in force, which makes an automatic Normal the owner's own. Disabled while saving and offline (`useOnline`). Errors show in `role="alert"`. The selection comes only from props, with no local copy.

- [ ] **Step 5: Put it on the page**

`PastDay` uses `pastDayHeadline` for its big line and gets the picker under its note, with `key={result.day}`, `rating={result.rating ?? 'normal'}` and `hasLog={result.committed > 0}`. `PastDay` renders only for past days, so today never shows it.

- [ ] **Step 6: Run the tests and see them pass**

Run: `pnpm e2e e2e/today.spec.ts -g "past day|rates a day|rating a day"`
Expected: PASS.

- [ ] **Step 7: Look at it on a phone-sized screen**

At 360 px wide, open a past day with nothing logged and one with food. The labels do not wrap or clip, and the selected choice is clear without relying on colour alone.

- [ ] **Step 8: Run every check**

Run: `pnpm lint`, `pnpm tsc --noEmit`, `pnpm test` (about 150 s), `pnpm e2e`, `pnpm e2e:pwa`
Expected: all pass. Lint and the type check can run together. Run the unit, e2e and PWA suites one after another: earlier runs timed out when they shared this PC, and e2e uses the fixed port 3100.

- [ ] **Step 9: Commit**

```bash
git add src e2e && git commit -m "feat(today): rate a day gone by as logged, normal, big or a blowout"
```

---

## After the build

- Pushing `main` deploys the app and applies migration 0009, so merge and push only when the owner says so.
- Phone check for the owner: open a missed day and see "No deficit"; rate it Blowout and see the week change; rate a light day As logged and see its deficit return; check that past weeks on Progress look right.
