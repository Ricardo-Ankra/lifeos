import { defineConfig, devices } from '@playwright/test';
import {
  E2E_GOOGLE_CLIENT_ID,
  E2E_GOOGLE_CLIENT_SECRET,
  E2E_PGLITE_DIR,
  E2E_PORT,
  E2E_SECRET,
  STORAGE_STATE,
  TEST_OWNER,
} from './e2e/test-owner';

// A small phone, so layout problems show up.
const PHONE = { width: 360, height: 780 };

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
  },
  projects: [
    // Every spec shares one database per run. `fresh` goes first, while no profile exists.
    {
      name: 'fresh',
      testMatch: /profile-gate\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: PHONE },
    },
    {
      name: 'chromium',
      testIgnore: /(profile-gate|pwa)\.spec\.ts/,
      dependencies: ['fresh'],
      use: { ...devices['Desktop Chrome'], viewport: PHONE },
    },
  ],
  webServer: {
    command: `pnpm exec tsx scripts/e2e-prepare.ts && pnpm exec next dev -p ${E2E_PORT}`,
    url: `http://localhost:${E2E_PORT}/sign-in`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_URL: '',
      // Seeds the meals the Shop tab lists (scripts/e2e-prepare.ts).
      E2E_SEED_MEAL: '1',
      NEXT_DIST_DIR: '.next-e2e',
      PGLITE_DIR: E2E_PGLITE_DIR,
      E2E_PGLITE_DIR,
      E2E_STORAGE_STATE: STORAGE_STATE,
      GOOGLE_CLIENT_ID: E2E_GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: E2E_GOOGLE_CLIENT_SECRET,
      OWNER_EMAIL: TEST_OWNER.email,
      BETTER_AUTH_SECRET: E2E_SECRET,
      BETTER_AUTH_URL: `http://localhost:${E2E_PORT}`,
      LIFEOS_FAKE_AI: '1',
      // The Shop tab talks to the fake Woolworths client, never the live site.
      LIFEOS_FAKE_SHOP: '1',
    },
  },
});
