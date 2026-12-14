# Plan 1 follow-ups

Items found in review of plan 1 and deliberately left for later plans. Read this before writing plan 2 and plan 3.

## Before plan 3 shows the projection or adds offline actions
- `forecast.projected` is inconsistent for today: once anything is logged today, the rest of today counts as zero intake, while empty future days count at the target. Fix before any screen shows `projected`.
- No sign-out control exists yet (sign-in landed in plan 1b). When it lands, the service worker cache `lifeos-v1` must be cleared on sign-out.
- Live sessions are not re-checked when `OWNER_EMAIL` changes: the old owner's session lasts until it expires (30 days). Revoke it by deleting the `session` rows or rotating `BETTER_AUTH_SECRET`.
- Service worker: network-first has no timeout (slow connections wait before the cached copy shows); the cache is never pruned within its name and every query variant of /today and /progress becomes its own entry; no e2e test proves /api and redirects are never cached.
- The carry action never resets an earlier carry back to 0 (it writes nothing when both carried and dropped are 0).

## Before plan 5 (Strava)
- Workout energy is entered in kcal even for a kJ owner, while rows show kJ.
- The proxy answers unauthenticated `/api/*` with a 307 to /sign-in rather than a 401; the Strava webhook route will need to be public and verified separately.

## Small items
- `carryNote` is stored as formatted kcal text; store the dropped number instead so kJ owners see kJ.
- `(app)/error.tsx` does not catch errors from `(app)/layout.tsx`; add `app/global-error.tsx`.
- `saveProfile` age check uses `localDay(now)`, not `logDayFor(now)` (matters only 00:00 to 04:00 on a birthday).
- `scripts/e2e-prepare.ts` guard is rooted at `process.cwd()`, not the package directory.
- `DayWatch` may refresh twice when the app returns on a new day.
- A `NotFoundError` on update shows the message but does not revalidate, so the vanished row stays listed until the next refresh.
- Session refresh happens only in server actions and /api/auth routes; a view-only phone keeps the 30-day expiry from sign-in.
- Settings polish: errors sit inside labels without `aria-describedby`; focus is lost after a save; `SettingsFormValues` is loosely typed.
- Tests: several assert only `toThrow()` or `instanceOf`; no age-boundary tests; 29 February and past-day `elapsedFraction` cases; e2e checks for Burnt and empty food are weak.
- Tidy-ups: inline 1.2 and 1,500/1,200 constants; duplicated Day parsing in dates.ts; `updatedAt` has no `$onUpdate`; duplicate `packageManager` in apps/web; no root lint script.
