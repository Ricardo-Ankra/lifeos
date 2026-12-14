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

These are steps for the owner. None of them have been done yet. Each one creates an outside resource or publishes code, so do them one at a time.

1. Create a private GitHub repository named `lifeos` and push `main` to it. Check that CI goes green.
2. Install the Vercel CLI and run `vercel link` from the repository root. Create a new project and set its root directory to `apps/web`.
3. Add Neon Postgres to the project through the Vercel Marketplace (`vercel integration add neon`). This sets `DATABASE_URL` in all environments.
4. Pull the environment into the web app: `vercel env pull apps/web/.env.local`.
5. Add `BETTER_AUTH_SECRET` (a new random value) for both Production and Preview, and `BETTER_AUTH_URL` (the production URL) for Production only, for example with `vercel env add`. Preview URLs differ for every deploy, so a preview needs its own `BETTER_AUTH_URL` or is used signed out.
6. Run the migrations against Neon: `pnpm --filter web db:migrate`.
7. Create the owner account. Give `OWNER_EMAIL` and `OWNER_PASSWORD` only in the shell for that one command, so they are never saved to a file:

   ```bash
   OWNER_EMAIL=you@example.com OWNER_PASSWORD='choose-a-long-password' pnpm --filter web owner:create
   ```

8. Connect the GitHub repository to the Vercel project so that pushes to `main` deploy to production.
9. On your phone, open the production URL, sign in, and choose Add to Home Screen. LifeOS should open standalone at Today.

## Documents

- Spec: [docs/superpowers/specs/2026-12-14-lifeos-design.md](docs/superpowers/specs/2026-12-14-lifeos-design.md)
- Plan 1 (skeleton and forecast): [docs/superpowers/plans/2026-12-14-lifeos-01-skeleton-and-forecast.md](docs/superpowers/plans/2026-12-14-lifeos-01-skeleton-and-forecast.md)
