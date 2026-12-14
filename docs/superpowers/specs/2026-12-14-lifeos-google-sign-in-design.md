# LifeOS: Google sign-in (short design)

Date: 2026-12-14. Status: approved by the owner, 2026-12-14. Amends the sign-in line of `2026-12-14-lifeos-design.md`.

## Intent

The owner wants to sign in with their Google account instead of an email and password. LifeOS stays a single-account app with no public sign-up.

## Approaches

- **Google only** (chosen by the owner): one way in, nothing to guess at, no password script. If the owner ever loses their Google account, a small script can add a password back.
- Google plus password: a backup route, but a second sign-in path to keep secure and a one-off owner script still to run.

## Design

- Better Auth's Google provider replaces email and password sign-in. Password sign-in is switched off everywhere, including tests.
- Only one Google account may sign in: the address in the `OWNER_EMAIL` environment variable, compared without regard to case. Any other Google account is refused before a user row is created, and the sign-in page says: "That Google account isn't allowed here."
- The first successful Google sign-in creates the owner's user row. The `owner:create` script, `createOwner` and `OWNER_PASSWORD` are removed.
- Sign-in page: the LifeOS name and one "Continue with Google" button. Google is asked to show its account chooser every time, so a phone with several Google accounts can pick the right one.
- New environment variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OWNER_EMAIL`. The owner sets these on Vercel (Production) in the dashboard, so neither the secret nor the email passes through chat or the repo. `.env.example` lists them, blank.
- Google OAuth client redirect addresses: `https://lifeos-peach-chi.vercel.app/api/auth/callback/google` and `http://localhost:3000/api/auth/callback/google`.
- Sessions stay as they are: 30 days, renewed daily.

## Calls left to the builder (Claude's, not the owner's)

- Browser tests cannot use real Google. They sign in by seeding a user and session in the test database and setting the signed session cookie, so no test-only sign-in route exists in the app.
- The allow-list check runs in a Better Auth database hook on user creation; a unit test proves that a second email is refused and the owner's email (any case) is accepted.
- If `OWNER_EMAIL` or the Google settings are missing in production, sign-in fails with a clear server log line instead of letting anyone in.

## Non-goals

Passkeys, other providers, more than one account, account linking.
