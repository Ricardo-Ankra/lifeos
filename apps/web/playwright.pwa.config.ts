import { defineConfig, devices } from '@playwright/test';
import {
  E2E_GOOGLE_CLIENT_ID,
  E2E_GOOGLE_CLIENT_SECRET,
  E2E_SECRET,
  PWA_PGLITE_DIR,
  PWA_PORT,
  PWA_STORAGE_STATE,
  TEST_OWNER,
} from './e2e/test-owner';

// The service worker only registers in a production build, so this run builds and starts
// the app instead of using `next dev`. Run with `pnpm --filter web e2e:pwa`.
const env = {
  DATABASE_URL: '',
  E2E_SEED_MEAL: '1',
  // The Shop tab talks to the fake Woolworths client, never the live site.
  LIFEOS_FAKE_SHOP: '1',
  NEXT_DIST_DIR: '.next-pwa',
  PGLITE_DIR: PWA_PGLITE_DIR,
  E2E_PGLITE_DIR: PWA_PGLITE_DIR,
  E2E_STORAGE_STATE: PWA_STORAGE_STATE,
  GOOGLE_CLIENT_ID: E2E_GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: E2E_GOOGLE_CLIENT_SECRET,
  OWNER_EMAIL: TEST_OWNER.email,
  BETTER_AUTH_SECRET: E2E_SECRET,
  BETTER_AUTH_URL: `http://localhost:${PWA_PORT}`,
};

export default defineConfig({
  testDir: './e2e',
  testMatch: /pwa\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PWA_PORT}`,
  },
  // A small phone, so layout problems show up.
  projects: [{ name: 'pwa', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 780 } } }],
  webServer: {
    command: `pnpm exec tsx scripts/e2e-prepare.ts && pnpm exec next build && pnpm exec next start -p ${PWA_PORT}`,
    url: `http://localhost:${PWA_PORT}/sign-in`,
    reuseExistingServer: false,
    timeout: 600_000,
    env,
  },
});
