# LifeOS

LifeOS is a personal progressive web app for tracking diet, planning shopping and forecasting fat loss. It is a single-user Next.js app, built as a pnpm workspace with the web app in `apps/web`.

## Prerequisites

- Node 22
- pnpm 11

## Commands

```bash
pnpm install   # install dependencies
pnpm dev       # start the web app in development
pnpm test      # run all tests
pnpm build     # production build
```

## Tests

```bash
pnpm test                                          # unit and integration tests (Vitest, in-memory PGlite)
pnpm --filter web e2e                              # Playwright end-to-end tests
pnpm --filter web e2e:pwa                          # Playwright PWA checks
pnpm --filter web exec playwright install chromium # one-off: browser needed by the two e2e commands
```

CI (`.github/workflows/ci.yml`) runs on every push and pull request: frozen install, lint, `pnpm test` and `pnpm build`. It does not run the Playwright e2e suites yet; run them locally.

## Deploy

The GitHub repository, the Vercel project (root directory `apps/web`) and the Neon database already exist, and the migrations have run. Production is at `https://lifeos-peach-chi.vercel.app`. Google is the only way to sign in, and only the Google account named in `OWNER_EMAIL` is let in. What is left for the owner:

1. Create a Google OAuth client (Google Cloud console, APIs and Services, Credentials, Create credentials, OAuth client ID, type Web application). Add both authorised redirect URIs:
   - `https://lifeos-peach-chi.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google`
2. In the Vercel dashboard, add these environment variables for Production: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the client above, and `OWNER_EMAIL` set to your own Google address (for example `you@example.com`). Setting them in the dashboard keeps the secret and your address out of chat and out of the repository.
3. Push `main`. Vercel deploys it to production.
4. On your phone, open the production address, tap Continue with Google, and choose Add to Home Screen. LifeOS should open standalone at Today.

If `OWNER_EMAIL` or the Google settings are missing, nobody can sign in and the server log says which variable is absent.

### Trying Google sign-in locally

Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OWNER_EMAIL` in `apps/web/.env.local`, then open `http://localhost:3000`. Leave `DATABASE_URL` blank in that file so development never touches the live database.

## Documents

- Spec: [docs/superpowers/specs/2026-12-14-lifeos-design.md](docs/superpowers/specs/2026-12-14-lifeos-design.md)
- Plan 1 (skeleton and forecast): [docs/superpowers/plans/2026-12-14-lifeos-01-skeleton-and-forecast.md](docs/superpowers/plans/2026-12-14-lifeos-01-skeleton-and-forecast.md)
