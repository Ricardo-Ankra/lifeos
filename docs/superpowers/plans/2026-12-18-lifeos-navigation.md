# Navigation pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings one tap from every tab, the Meals tab as a library of Meals, My foods and Restaurants, and Today's day arrows that name the day they open.

**Architecture:** Two small pure modules hold the decisions that tests pin: `src/components/nav-links.ts` (where Settings' Back goes) and `src/components/day-arrows.ts` (what Today's arrows say). Two small components render the shared pieces: `SettingsLink` (the gear) and `LibraryHeader` (title, gear and the three-part switch). Pages only place them. No route moves.

**Tech Stack:** Next.js 16.5, React 19.3, Tailwind, TypeScript strict, Vitest, Playwright with `LIFEOS_FAKE_AI=1`, pnpm.

**Spec:** docs/superpowers/specs/2026-12-18-lifeos-navigation-design.md

## Global Constraints

- Work in the worktree `.worktrees/navigation`, branch `navigation`. Other sessions use the main folder and `.worktrees/photo-logging`; leave them alone.
- All commands run from `apps/web`. Unit: `pnpm vitest run <file>`. Type check: `pnpm exec next typegen && pnpm exec tsc --noEmit`. Lint: `pnpm lint`. E2E: `pnpm exec playwright test <spec> e2e/profile-gate.spec.ts` (the gate spec seeds the `fresh` project and must run alongside).
- Routes stay: `/today`, `/week`, `/shop`, `/meals`, `/meals/foods`, `/eat-out`, `/settings`. No redirects added.
- The gear: a 44 px round link (`size-11`, same look as Today's current round buttons), accessible name exactly "Settings", at the right end of the title row on Today, Week, Shop, Meals and Progress, in every state of those screens (the profile gate included). Its href is `/settings?from=<tab>`.
- The library switch reads **Meals | My foods | Restaurants**, links to `/meals`, `/meals/foods`, `/eat-out`, marks the current part with `aria-current="page"`, and sits in a `nav` named "Library". The title above it is "Meals" (h1) on all three screens.
- The bottom tab bar shows Meals as current on `/meals`, `/meals/foods` and `/eat-out`.
- The "Eating out" button on Today stays and still opens `/eat-out`.
- Detail screens (`/meals/[id]`, `/meals/new`, `/meals/foods/[id]`) keep their Back links unchanged.
- Today's day arrows: back text is the short weekday of the day before ("Thu"); forward text is the short weekday of the day after, or "Today" when that day is today. Accessible names: "Previous day, Thursday", "Next day, Saturday", "Next day, today". No forward arrow on today.
- Copy: South African English, no em or en dashes in copy or comments. Exact copy is in each task; use it verbatim.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Running `next dev` with `NEXT_DIST_DIR` rewrites `apps/web/tsconfig.json`; restore it with `git checkout -- apps/web/tsconfig.json` and never commit it.

## Review Focus

1. A junk or repeated `from` (`?from=nonsense`, `?from=week&from=shop`, `?from=settings`) sends Settings' Back to Today, never to an unknown address (Task 1 unit test).
2. Before the profile is set, Week, Shop and Progress show their gate; the gear must still be there, and "Open Settings" in the gate must not be confused with it (Task 1 e2e, exact name match).
3. A restaurant open on `/eat-out?r=<id>`, or a typed one on `/eat-out?name=...`: the shared header and switch stay on top with Restaurants current (Task 2 e2e).
4. A past day at a month or week boundary: on 1 Dec the back arrow reads "Mon" and forward "Wed" (Task 3 unit test).
5. 360 px wide: the library switch's three parts sit on one line, and Today's title row does not wrap on a "Wednesday" (Task 2 and Task 3 e2e).

---

### Task 0: Workspace

- [ ] **Step 1:** In `.worktrees/navigation/apps/web`: `pnpm install --frozen-lockfile`, then `pnpm exec next typegen`.
- [ ] **Step 2:** Baseline: `pnpm vitest run` passes (993 tests at main 0029e41). `git status --short` is clean.

### Task 1: The gear on every tab, and Settings' Back

**Files:**
- Create: `src/components/nav-links.ts`, `src/components/nav-links.test.ts`, `src/components/settings-link.tsx`, `e2e/navigation.spec.ts`
- Modify: `src/components/icons.tsx` (`SettingsIcon` becomes a gear), `src/app/(app)/today/page.tsx` (Header), `src/app/(app)/week/page.tsx`, `src/app/(app)/shop/page.tsx`, `src/app/(app)/meals/page.tsx`, `src/app/(app)/progress/page.tsx` (both headers: gate and normal), `src/app/(app)/settings/page.tsx`, `e2e/profile-gate.spec.ts`

**Interfaces:**
- Consumes: `TabId` from `src/components/bottom-tabs.tsx`.
- Produces: `settingsHref(from: TabId): string`; `settingsBack(from: string | string[] | undefined): { href: string; label: string }`; `<SettingsLink from={tab} />`. Task 2 places `SettingsLink` in the library header with `from="meals"`.

- [ ] **Step 1: Write the failing unit tests** in `src/components/nav-links.test.ts`:

```ts
expect(settingsHref('week')).toBe('/settings?from=week');
expect(settingsBack('week')).toEqual({ href: '/week', label: 'Back to Week' });
expect(settingsBack('meals')).toEqual({ href: '/meals', label: 'Back to Meals' });
expect(settingsBack('progress')).toEqual({ href: '/progress', label: 'Back to Progress' });
expect(settingsBack(undefined)).toEqual({ href: '/today', label: 'Back to Today' });
expect(settingsBack('nonsense')).toEqual({ href: '/today', label: 'Back to Today' });
expect(settingsBack('settings')).toEqual({ href: '/today', label: 'Back to Today' });
expect(settingsBack(['week', 'shop'])).toEqual({ href: '/today', label: 'Back to Today' });
```

- [ ] **Step 2:** `pnpm vitest run src/components/nav-links.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `settingsHref` and `settingsBack` in `src/components/nav-links.ts`. The tab names come from the same list as the bottom tabs (export the `TABS` list or its labels from `bottom-tabs.tsx` rather than repeating them).
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5: The gear.** Redraw `SettingsIcon` in `icons.tsx` as a gear in the same 24 px stroke style (a toothed ring around a small circle). Create `SettingsLink({ from }: { from: TabId })` in `settings-link.tsx`: a `Link` to `settingsHref(from)`, `aria-label="Settings"`, class `grid size-11 shrink-0 place-items-center rounded-full bg-panel text-ink hover:bg-sunken`, icon size 22.
- [ ] **Step 6: Place it.** Right end of the title row on Today (replacing its current link), Week (after the week arrows), Shop (after the week arrows), Meals (after "New meal"; Task 2 moves this into the library header) and Progress (both the gate header and the normal one; make the header `justify-between`). Every render path of each page shows it.
- [ ] **Step 7: Settings' Back.** `SettingsPage` takes `searchParams: Promise<{ from?: string | string[] }>` and its Back link uses `settingsBack(from)` for its href and `aria-label`.
- [ ] **Step 8: E2E** in `e2e/navigation.spec.ts` (owner storage state, profile set via `e2e/profile.ts` as the other specs do):
  - `test('every tab has Settings in the same place')`: for each of `today, week, shop, meals, progress`, `page.goto('/<tab>')`, then `expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('href', '/settings?from=<tab>')`.
  - `test('Settings goes back to the tab it came from')`: from `/shop` click the Settings link, expect URL `/settings?from=shop`, click `getByRole('link', { name: 'Back to Shop' })`, expect URL `/shop`.
  - In `e2e/profile-gate.spec.ts`, inside the existing loop, add: `await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('href', `/settings?from=${screen}`)`.
- [ ] **Step 9:** `pnpm exec playwright test e2e/navigation.spec.ts e2e/profile-gate.spec.ts e2e/today.spec.ts e2e/settings.spec.ts` passes; type check and lint clean.
- [ ] **Step 10: Commit** `feat(nav): Settings from every tab, and Back returns to that tab`.

### Task 2: Meals becomes the library

**Files:**
- Create: `src/components/library-header.tsx`
- Modify: `src/app/(app)/meals/page.tsx`, `src/app/(app)/meals/foods/page.tsx`, `src/app/(app)/eat-out/page.tsx`, `e2e/eat-out.spec.ts`, `e2e/my-foods.spec.ts` (only if it breaks), `e2e/navigation.spec.ts`

**Interfaces:**
- Consumes: `SettingsLink` from Task 1.
- Produces: `LibraryHeader({ current, action }: { current: 'meals' | 'foods' | 'restaurants'; action?: React.ReactNode })`.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/navigation.spec.ts`:
  - `test('the Meals tab holds meals, foods and restaurants')`: on `/meals`, the `navigation` named "Library" holds links "Meals", "My foods", "Restaurants" with hrefs `/meals`, `/meals/foods`, `/eat-out`; "Meals" has `aria-current="page"`. Click "My foods": URL `/meals/foods`, h1 "Meals", "My foods" current. Click "Restaurants": URL `/eat-out`, h1 "Meals", "Restaurants" current, and in the `navigation` named "Main" the "Meals" link has `aria-current="page"`.
  - `test('the library switch fits one line at 360 px')`: on `/meals`, the three switch links' bounding boxes share the same `y`.
  - `test('a restaurant keeps the library header')`: find a restaurant the way `e2e/eat-out.spec.ts` does, then on `/eat-out?r=<id>` "Restaurants" is current and the Settings link is visible.
- [ ] **Step 2:** Run them. Expected: FAIL (no "Library" navigation).
- [ ] **Step 3: Implement `LibraryHeader`.** A `header`: first row the h1 "Meals" (class `pageTitle`) on the left, and on the right `action` then `<SettingsLink from="meals" />`; second row `<nav aria-label="Library">` with the three links as equal-width parts of one rounded track (`bg-sunken` track, current part `bg-panel` with `font-bold text-ink`, others `font-semibold text-muted`, each `min-h-11`).
- [ ] **Step 4: Use it.** `/meals`: `<LibraryHeader current="meals" action={New meal link} />`; the "My foods" button goes; the filter form and list stay. `/meals/foods`: `<LibraryHeader current="foods" />`; the "Back to Meals" link and old h1 go. `/eat-out`: `<LibraryHeader current="restaurants" />` in every render path (profile gate included); the "Back to Today" link and the "Eating out" h1 go; `BottomTabs active="meals"`.
- [ ] **Step 5: Update existing e2e.** `e2e/eat-out.spec.ts:75` expected the h1 "Eating out"; it now expects `getByRole('link', { name: 'Restaurants' })` to have `aria-current="page"`. The Today button test at line 313 stays as it is. Fix any other assertion that relied on the old title or Back link, changing nothing else.
- [ ] **Step 6:** `pnpm exec playwright test e2e/navigation.spec.ts e2e/eat-out.spec.ts e2e/my-foods.spec.ts e2e/meals.spec.ts e2e/profile-gate.spec.ts` passes; type check and lint clean.
- [ ] **Step 7: Commit** `feat(nav): Meals tab holds meals, my foods and restaurants`.

### Task 3: Today's arrows name the day

**Files:**
- Create: `src/components/day-arrows.ts`, `src/components/day-arrows.test.ts`
- Modify: `src/app/(app)/today/page.tsx` (Header), `e2e/today.spec.ts`

**Interfaces:**
- Consumes: `addDays`, `formatShortWeekday`, `formatLogDay` from `src/domain/dates.ts`; the page's existing `dayHref`.
- Produces: `type DayArrow = { day: Day; text: string; label: string }` and `dayArrows(day: Day, today: Day): { back: DayArrow; forward: DayArrow | null }`. The page builds hrefs with `dayHref(arrow.day, today)`.

- [ ] **Step 1: Write the failing unit tests** in `src/components/day-arrows.test.ts` (2026-12-18 is a Friday):

```ts
expect(dayArrows('2026-12-18', '2026-12-18')).toEqual({
  back: { day: '2026-12-17', text: 'Thu', label: 'Previous day, Thursday' },
  forward: null,
});
expect(dayArrows('2026-12-17', '2026-12-18').forward).toEqual({ day: '2026-12-18', text: 'Today', label: 'Next day, today' });
expect(dayArrows('2026-12-16', '2026-12-18')).toEqual({
  back: { day: '2026-12-15', text: 'Tue', label: 'Previous day, Tuesday' },
  forward: { day: '2026-12-17', text: 'Thu', label: 'Next day, Thursday' },
});
expect(dayArrows('2026-12-01', '2026-12-18')).toEqual({
  back: { day: '2026-11-30', text: 'Mon', label: 'Previous day, Monday' },
  forward: { day: '2026-12-02', text: 'Wed', label: 'Next day, Wednesday' },
});
```

- [ ] **Step 2:** `pnpm vitest run src/components/day-arrows.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `dayArrows`.** Short text from `formatShortWeekday`; the long weekday as `formatLogDay` gives it (its first word).
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5: The header.** Title row: title and subtitle on the left as now, `SettingsLink from="today"` on the right. Below it a `nav` named "Days", `flex justify-between`: the back link on the left (`BackIcon` then the text), the forward link on the right when there is one (text then `ChevronIcon`). Both are pills: `inline-flex min-h-11 items-center gap-1 rounded-full bg-panel px-4 text-[0.9375rem] font-bold text-ink hover:bg-sunken`, with `aria-label` set to the arrow's `label`.
- [ ] **Step 6: E2E** in `e2e/today.spec.ts`. The existing clicks on "Previous day" and "Next day" keep working (Playwright matches the start of the name). Add `test('the day arrows say which day they open')`: on `/today`, the "Previous day" link's name matches `/^Previous day, (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/` and there is no "Next day" link; click it, and the "Next day" link reads "Today" with name "Next day, today". Then keep clicking "Previous day" (at most six times) until the h1 reads "Wednesday", the longest name, and assert the h1 and the Settings link have the same bounding-box `y` (no wrap).
- [ ] **Step 7:** `pnpm exec playwright test e2e/today.spec.ts e2e/pwa.spec.ts e2e/profile-gate.spec.ts` and `pnpm vitest run` pass; type check and lint clean. If `e2e/pwa.spec.ts` needs the production suite, run `pnpm e2e:pwa` instead.
- [ ] **Step 8: Commit** `feat(today): day arrows name the day they open`.
