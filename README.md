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

1. In the Google Cloud console, set up Google Auth Platform first: app name LifeOS, a support email, Audience External and a contact email. On the Audience page either choose Publish app (basic sign-in with the default openid, email and profile scopes needs no Google review) or add your own Google address as a test user. Without this, Google shows its own "Access blocked" error and never returns to LifeOS. Then create the client under Google Auth Platform > Clients (type Web application) and add both authorised redirect URIs:
   - `https://lifeos-peach-chi.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google`
2. In the Vercel dashboard, add these environment variables for Production: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the client above, and `OWNER_EMAIL` set to your own Google address (for example `you@example.com`). Setting them in the dashboard keeps the secret and your address out of chat and out of the repository. Production also needs `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, which are already set. Preview deployments have no auth settings, so nobody can sign in there.
3. Push `main`. Vercel deploys it to production.
4. On your phone, open the production address, tap Continue with Google, and choose Add to Home Screen. LifeOS should open standalone at Today. On an iPhone the home-screen app may keep its own cookies apart from Safari, so expect to sign in once more inside the installed app.

If `OWNER_EMAIL` or the Google settings are missing, nobody can sign in and the server log says which variable is absent.

### Trying Google sign-in locally

Copy `apps/web/.env.example` to `apps/web/.env.local`. It also carries `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`; fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OWNER_EMAIL`, then open `http://localhost:3000`. Leave `DATABASE_URL` blank in that file so development never touches the live database.

## Documents

- Spec: [docs/superpowers/specs/2026-12-14-lifeos-design.md](docs/superpowers/specs/2026-12-14-lifeos-design.md)
- Plan 1 (skeleton and forecast): [docs/superpowers/plans/2026-12-14-lifeos-01-skeleton-and-forecast.md](docs/superpowers/plans/2026-12-14-lifeos-01-skeleton-and-forecast.md)
