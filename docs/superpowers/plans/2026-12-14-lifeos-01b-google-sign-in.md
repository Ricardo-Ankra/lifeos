# LifeOS Google Sign-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace email and password sign-in with Google sign-in, limited to the one owner address in `OWNER_EMAIL`.

**Architecture:** Better Auth's Google social provider is the only sign-in method. Its `user.validateUserInfo` gate (runs before user creation and before every Google sign-in, and fails closed) refuses any address other than `OWNER_EMAIL`. Browser tests never touch Google: `scripts/e2e-prepare.ts` seeds the owner and writes a signed session cookie with Better Auth's own `testUtils` plugin, which never enters the app's auth instance.

**Tech Stack:** Next.js 16.5.1 App Router, Better Auth 1.7.30 (`socialProviders.google`, `user.validateUserInfo`, `testUtils` from `better-auth/plugins`), Drizzle with PGlite in tests, Vitest 5.1.2, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-lifeos-google-sign-in-design.md` (amends `docs/superpowers/specs/2026-12-14-lifeos-design.md`).

## Global Constraints

- No new dependencies. Everything used ships in `better-auth@1.7.30`.
- Google is the only sign-in method. Remove the `emailAndPassword` block entirely; do not leave it enabled behind a flag, including for tests.
- Environment variable names, exactly: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OWNER_EMAIL`.
- Owner match: trim both sides and compare lower-case. A missing or blank `OWNER_EMAIL` refuses everyone with code `not_configured` and logs one `console.error` line naming the variable.
- An identity whose `emailVerified` is exactly `false` is refused. `undefined` is not a refusal.
- Rejection code for a different address, exactly: `not_allowed`.
- Copy, exactly: button `Continue with Google`; `not_allowed` message `That Google account isn't allowed here.`; any other error `Google sign-in didn't work. Please try again.`; page heading `LifeOS`.
- Google request: `prompt: 'select_account'`. Client call: `callbackURL: '/today'`, `errorCallbackURL: '/sign-in'`.
- `account: { encryptOAuthTokens: true }`. LifeOS never uses Google's tokens, so they are stored encrypted (Claude's call).
- Unchanged: 30-day sessions with `updateAge` of one day, `nextCookies()` plugin, lazy cached `getAuth()`, `requireOwner()` reading `headers()` before `getAuth()`.
- `testUtils` appears only in `scripts/e2e-prepare.ts`, never in `src/`.
- No secret or real email address in the repo. `.env.example` values stay blank.
- Writing rules for all copy, comments and docs: no em dashes or en dashes, South African spelling.

## Review Focus

1. A second Google account on the same phone (a partner's, a work account) is chosen in Google's account picker: it is refused, no `user` row is created, and the sign-in page shows the `not_allowed` message. Pinned in Task 1 (gate unit tests) and Task 2 (message e2e).
2. `OWNER_EMAIL` on Vercel typed with capitals or a trailing space: the owner still gets in. Pinned in Task 1.
3. `OWNER_EMAIL` or the Google credentials missing in production: nobody gets in, the server logs why, and the page shows the generic message instead of crashing. Pinned in Task 1 (`not_configured`, social sign-in refused without credentials).
4. The home-screen app opens on `/sign-in` while already signed in: it goes straight to `/today`. Pinned in Task 2.
5. The owner cancels Google's chooser (Google returns `error=access_denied`): the page shows the generic message and the button works again. Pinned in Task 2.

---

## File Structure

- Create `apps/web/src/auth/owner-gate.ts`: pure owner check plus the rejection codes.
- Create `apps/web/src/auth/owner-gate.test.ts`.
- Modify `apps/web/src/auth/auth.ts`: settings, options builder, Google provider, gate wiring.
- Modify `apps/web/src/auth/auth.test.ts`: replace the password tests.
- Delete `apps/web/src/auth/create-owner.ts`, `apps/web/scripts/create-owner.ts`; remove `owner:create` from `apps/web/package.json`.
- Modify `apps/web/scripts/e2e-prepare.ts`: seed owner row, write storage state with `testUtils`.
- Delete `apps/web/e2e/global-setup.ts`, `apps/web/e2e/global-setup-pwa.ts`; modify `apps/web/playwright.config.ts`, `apps/web/playwright.pwa.config.ts`, `apps/web/e2e/test-owner.ts`, `apps/web/e2e/pwa.spec.ts` (import path only).
- Modify `apps/web/src/auth/public-paths.test.ts` (path examples only), `apps/web/src/server/test-helpers.ts` (comment only), `apps/web/.env.example`.
- Replace `apps/web/src/app/sign-in/page.tsx` (server component); create `apps/web/src/app/sign-in/messages.ts`, `apps/web/src/app/sign-in/messages.test.ts`, `apps/web/src/components/google-sign-in-button.tsx`.
- Create `apps/web/e2e/sign-in.spec.ts`.
- Modify root `README.md` (Deploy section) and `docs/superpowers/plans/2026-12-14-lifeos-01-followups.md` (drop the resolved sign-in bullet).

---

### Task 1: Google-only auth with the owner gate, and session seeding for browser tests

**Files:**
- Create: `apps/web/src/auth/owner-gate.ts`, `apps/web/src/auth/owner-gate.test.ts`
- Modify: `apps/web/src/auth/auth.ts`, `apps/web/src/auth/auth.test.ts`, `apps/web/scripts/e2e-prepare.ts`, `apps/web/playwright.config.ts`, `apps/web/playwright.pwa.config.ts`, `apps/web/e2e/test-owner.ts`, `apps/web/e2e/pwa.spec.ts`, `apps/web/src/auth/public-paths.test.ts`, `apps/web/src/server/test-helpers.ts`, `apps/web/.env.example`, `apps/web/package.json`
- Delete: `apps/web/src/auth/create-owner.ts`, `apps/web/scripts/create-owner.ts`, `apps/web/e2e/global-setup.ts`, `apps/web/e2e/global-setup-pwa.ts`

**Interfaces:**
- Consumes: `getDb`, `type Db` from `@/db/client`; `user` from `@/db/schema`; `openDb` from `src/db/client`; `assertSafeE2eDir` from `src/db/e2e-dir`; `createTestDb`, `closeTestDbs` from `@/db/test-db`.
- Produces:
  - `owner-gate.ts`: `export const NOT_ALLOWED = 'not_allowed'`, `export const NOT_CONFIGURED = 'not_configured'`, `export function checkOwner(identity: { email?: string | null; emailVerified?: boolean | null }, ownerEmail: string | undefined): { error: string; errorDescription?: string } | undefined` (`undefined` means allowed).
  - `auth.ts`: `export type AuthSettings = { ownerEmail?: string; googleClientId?: string; googleClientSecret?: string }`, `export function readAuthSettings(env?: NodeJS.ProcessEnv): AuthSettings`, `export function authOptions(db: Db, settings: AuthSettings)` (a `BetterAuthOptions` object, `satisfies`, so plugin types still infer), `export function createAuth(db: Db, settings?: AuthSettings)` (defaults to `readAuthSettings()`), `getAuth()` unchanged in signature.
  - `e2e/test-owner.ts`: `TEST_OWNER = { email, name }` (no password), `STORAGE_STATE = 'e2e/.auth/owner.json'`, `PWA_STORAGE_STATE = 'e2e/.auth/owner-pwa.json'`, `E2E_GOOGLE_CLIENT_ID = 'e2e-fake-client-id'`, `E2E_GOOGLE_CLIENT_SECRET = 'e2e-fake-client-secret'`, existing port, dir and secret constants unchanged.

- [ ] **Step 1: Write the failing gate tests** in `owner-gate.test.ts`:

```ts
const OWNER = 'owner@example.test';
it('allows the owner', () => expect(checkOwner({ email: OWNER, emailVerified: true }, OWNER)).toBeUndefined());
it('ignores case and spaces on both sides', () =>
  expect(checkOwner({ email: ' Owner@Example.TEST ' }, '  OWNER@example.test ')).toBeUndefined());
it('refuses another address', () =>
  expect(checkOwner({ email: 'partner@example.test', emailVerified: true }, OWNER)).toEqual({
    error: 'not_allowed', errorDescription: "That Google account isn't allowed here." }));
it.each([undefined, '', '   '])('refuses everyone when OWNER_EMAIL is %j', (owner) =>
  expect(checkOwner({ email: OWNER }, owner)?.error).toBe('not_configured'));
it.each([undefined, null, ''])('refuses a missing email (%j)', (email) =>
  expect(checkOwner({ email }, OWNER)?.error).toBe('not_allowed'));
it('refuses an unverified Google address', () =>
  expect(checkOwner({ email: OWNER, emailVerified: false }, OWNER)?.error).toBe('not_allowed'));
```

- [ ] **Step 2: Run** `pnpm --filter web exec vitest run src/auth/owner-gate.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `checkOwner`** in `src/auth/owner-gate.ts`. The `not_configured` branch also calls `console.error('LifeOS sign-in: OWNER_EMAIL is not set, so every sign-in is refused.')`; silence it in tests with `vi.spyOn(console, 'error').mockImplementation(() => {})`.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Replace `auth.test.ts`** with these tests (each uses `createTestDb()` and `afterEach(closeTestDbs)`; `SETTINGS = { ownerEmail: 'owner@example.test', googleClientId: 'test-client-id', googleClientSecret: 'test-client-secret' }`):
  - `wires the owner gate into Better Auth`: `const gate = createAuth(db, SETTINGS).options.user?.validateUserInfo!`; calling it with `{ user: { email: 'partner@example.test' }, source: { method: 'oauth', oauth: { providerId: 'google' }, action: 'create-user' } }` and `{} as never` resolves to `{ error: 'not_allowed', ... }`; the same with `'OWNER@example.test'` resolves to `undefined`.
  - `password sign-in is gone`: `auth.api.signInEmail({ body: { email: 'owner@example.test', password: 'whatever-123' } })` rejects, and `auth.api.signUpEmail({ body: { email: 'x@example.test', password: 'some password 12', name: 'X' } })` rejects.
  - `Google sign-in asks for the account chooser`: `const res = await auth.api.signInSocial({ body: { provider: 'google', callbackURL: '/today', errorCallbackURL: '/sign-in' } })`; `const url = new URL(res.url!)`; expect `url.origin` `'https://accounts.google.com'`, `url.searchParams.get('prompt')` `'select_account'`, `url.searchParams.get('client_id')` `'test-client-id'`, `url.searchParams.get('redirect_uri')` `'http://localhost:3000/api/auth/callback/google'`.
  - `without Google credentials, Google sign-in is refused`: `createAuth(db, { ownerEmail: 'owner@example.test' })`, the same `signInSocial` call rejects.
  - `sessions still last 30 days`: `createAuth(db, SETTINGS).options.session` equals `{ expiresIn: 2592000, updateAge: 86400 }`.

- [ ] **Step 6: Run** `pnpm --filter web exec vitest run src/auth/auth.test.ts`. Expected: FAIL (gate not wired, password still on).

- [ ] **Step 7: Implement in `auth.ts`.** `readAuthSettings` reads the three variables. `authOptions` keeps the current database, logger, session and `nextCookies()` settings, drops `emailAndPassword`, adds `account: { encryptOAuthTokens: true }`, adds `user: { validateUserInfo: ({ user }) => checkOwner(user, settings.ownerEmail) }`, and adds `socialProviders: { google: { clientId, clientSecret, prompt: 'select_account' } }` only when both Google values are non-blank. When either is blank and `process.env.VITEST` is unset, `console.error('LifeOS sign-in: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is not set, so Google sign-in is off.')`. `createAuth(db, settings = readAuthSettings())` returns `betterAuth(authOptions(db, settings))`. `cli-config.ts` keeps working unchanged (it calls `createAuth` with one argument).

- [ ] **Step 8: Run** `pnpm --filter web exec vitest run src/auth`. Expected: PASS.

- [ ] **Step 9: Remove the password path.** Delete `src/auth/create-owner.ts` and `scripts/create-owner.ts`, remove the `owner:create` script from `package.json`, change the `test-helpers.ts` comment to "Inserts a user row directly, as Google sign-in would.", and in `public-paths.test.ts` replace the `'/api/auth/sign-in/email'` example with `'/api/auth/sign-in/social'` and add `'/api/auth/callback/google'`. In `.env.example` replace the owner block with:

```
# Google OAuth client (Google Cloud Console > Google Auth Platform > Clients).
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# The one Google address allowed to sign in. Never commit a real value.
OWNER_EMAIL=
```

- [ ] **Step 10: Rewrite `scripts/e2e-prepare.ts`** so it no longer signs in through the UI. After `migrate()`: insert the owner `user` row directly (`id: randomUUID()`, `TEST_OWNER.email`, `TEST_OWNER.name`, `emailVerified: true`); build a test-only instance `betterAuth({ ...authOptions(handle.db, { ownerEmail: TEST_OWNER.email }), plugins: [testUtils()] })` with `testUtils` from `better-auth/plugins`; `const { cookies } = await (await testAuth.$context).test.login({ userId })`; write `process.env.E2E_STORAGE_STATE` (required, throw if unset) as Playwright storage state `{ cookies, origins: [] }`, mapping each cookie to Playwright's shape (`expires` defaults to `-1`, `httpOnly` to `true`, `secure` to `false`, `sameSite` to `'Lax'`) and creating the parent folder. Keep the existing `assertSafeE2eDir` guard and `DATABASE_URL = ''` line. A comment states that `testUtils` must never be added to `src/auth/auth.ts`.

- [ ] **Step 11: Wire the Playwright configs.** In both configs remove `globalSetup`, and add to the webServer `env`: `E2E_STORAGE_STATE` (`STORAGE_STATE` or `PWA_STORAGE_STATE`), `GOOGLE_CLIENT_ID: E2E_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET: E2E_GOOGLE_CLIENT_SECRET`, `OWNER_EMAIL: TEST_OWNER.email`. Delete both global-setup files, update `e2e/test-owner.ts` per Interfaces, and point `pwa.spec.ts` at `PWA_STORAGE_STATE` from `./test-owner`.

- [ ] **Step 12: Verify everything.** Run, from the repo root: `pnpm test`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`, `pnpm build` (with only a fake `BETTER_AUTH_SECRET`, as CI does), `pnpm --filter web e2e`, `pnpm --filter web e2e:pwa`. Expected: all pass. The existing e2e specs pass unchanged because they now start already signed in. `git grep -n "testUtils" -- apps/web/src` prints nothing.

- [ ] **Step 13: Commit**

```bash
git add -A apps/web
git commit -m "feat(auth): Google-only sign-in limited to OWNER_EMAIL; seed e2e sessions with testUtils"
```

### Task 2: Google sign-in page, browser tests and docs

**Files:**
- Replace: `apps/web/src/app/sign-in/page.tsx`
- Create: `apps/web/src/app/sign-in/messages.ts`, `apps/web/src/app/sign-in/messages.test.ts`, `apps/web/src/components/google-sign-in-button.tsx`, `apps/web/e2e/sign-in.spec.ts`
- Modify: `README.md`, `docs/superpowers/plans/2026-12-14-lifeos-01-followups.md`

**Interfaces:**
- Consumes: `getAuth()` from `@/auth/auth`; `authClient` from `@/auth/auth-client`; `NOT_ALLOWED` from `@/auth/owner-gate`; `STORAGE_STATE`, `E2E_PORT`, `E2E_GOOGLE_CLIENT_ID` from `e2e/test-owner.ts`.
- Produces: `export function signInErrorMessage(code: string | undefined): string | null`; `export function GoogleSignInButton(): JSX.Element` (client component).

- [ ] **Step 1: Write the failing message tests** in `messages.test.ts`: `undefined` gives `null`; `'not_allowed'` gives `"That Google account isn't allowed here."`; `'access_denied'`, `'validation_failed'` and `'not_configured'` each give `"Google sign-in didn't work. Please try again."`.

- [ ] **Step 2: Run** `pnpm --filter web exec vitest run src/app/sign-in`. Expected: FAIL, module not found. (Add `'src/app/**/*.test.ts'` to Vitest `include` only if the current pattern `src/**/*.test.ts` does not already pick it up; it should.)

- [ ] **Step 3: Implement `signInErrorMessage`**, then run the same command. Expected: PASS.

- [ ] **Step 4: Write the failing e2e spec** `e2e/sign-in.spec.ts`:
  - Signed out (`test.use({ storageState: { cookies: [], origins: [] } })`):
    - `shows only the Google button`: `getByRole('heading', { name: 'LifeOS' })` and `getByRole('button', { name: 'Continue with Google' })` visible; `page.getByLabel('Password')` has count 0.
    - `sends the owner to Google's account chooser`: `await page.route('https://accounts.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>stub</p>' }))`; click the button; `await page.waitForURL(/accounts\.google\.com/)`; then `prompt` is `'select_account'`, `client_id` is `E2E_GOOGLE_CLIENT_ID`, `redirect_uri` is `` `http://localhost:${E2E_PORT}/api/auth/callback/google` ``. No request leaves the machine.
    - `explains a refused account`: `page.goto('/sign-in?error=not_allowed')`; `getByRole('alert')` has text `That Google account isn't allowed here.`
    - `explains a cancelled sign-in and lets the owner retry`: `page.goto('/sign-in?error=access_denied')`; the alert has the generic text and the button is enabled.
  - Signed in (`test.use({ storageState: STORAGE_STATE })`):
    - `skips sign-in when already signed in`: `page.goto('/sign-in')`, then `toHaveURL(/\/today$/)`.

- [ ] **Step 5: Run** `pnpm --filter web exec playwright test e2e/sign-in.spec.ts`. Expected: FAIL (old password form).

- [ ] **Step 6: Implement the page.** `page.tsx` becomes an async server component taking `searchParams: Promise<{ error?: string | string[] }>`: `await headers()`, then `getAuth().api.getSession`, and `redirect('/today')` when a session exists; take the first `error` value; render, in the current centred `max-w-sm` layout, an `h1` `LifeOS`, the message from `signInErrorMessage` in a `<p role="alert">` when not null, and `<GoogleSignInButton />`. The button component calls `authClient.signIn.social({ provider: 'google', callbackURL: '/today', errorCallbackURL: '/sign-in' })`, is disabled while waiting, and on a returned error shows the generic message in its own `role="alert"` paragraph and re-enables. Keep the existing button styling classes.

- [ ] **Step 7: Run** the spec again, then the full suites: `pnpm test`, `pnpm --filter web lint`, `pnpm --filter web exec tsc --noEmit`, `pnpm build`, `pnpm --filter web e2e`, `pnpm --filter web e2e:pwa`. Expected: all pass.

- [ ] **Step 8: Update the docs.** In `README.md`, rewrite the Deploy section to the current state: the GitHub repo, Vercel project (root `apps/web`) and Neon database exist and migrations have run; the owner's remaining steps are (1) create the Google OAuth client with both redirect addresses from the spec, (2) add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OWNER_EMAIL` for Production in the Vercel dashboard, (3) push `main`, (4) sign in on the phone and Add to Home Screen. Add a local-development note: put the three variables in `apps/web/.env.local` to try Google sign-in on `http://localhost:3000`, and leave `DATABASE_URL` blank there so dev never touches the live database. Remove every `owner:create` and `OWNER_PASSWORD` mention. In the follow-ups doc, delete the bullet starting "Sign-in shows the credential error" (both halves are now handled).

- [ ] **Step 9: Commit**

```bash
git add -A apps/web README.md docs/superpowers/plans/2026-12-14-lifeos-01-followups.md
git commit -m "feat(sign-in): Continue with Google page, refusal messages, signed-in redirect"
```

### Task 3: Owner checkpoint (controller and owner, not a subagent)

- [ ] **Step 1:** The owner confirms the Google OAuth client exists and that `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OWNER_EMAIL` are set for Production on Vercel. Do this before pushing: a deploy without them is safe (sign-in refuses everyone) but useless.
- [ ] **Step 2:** Ask the owner before pushing `main`; a push deploys to production.
- [ ] **Step 3:** After the deploy is Ready, check `https://lifeos-peach-chi.vercel.app/sign-in` returns 200 and shows `Continue with Google`. The owner signs in on the phone, lands on Settings or Today, and adds LifeOS to the home screen.
