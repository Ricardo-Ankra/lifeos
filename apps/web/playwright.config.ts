import { defineConfig, devices } from '@playwright/test';
import { E2E_PGLITE_DIR, E2E_PORT, E2E_SECRET } from './e2e/test-owner';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    viewport: { width: 390, height: 844 },
  },
  projects: [
    // Every spec shares one database per run. `fresh` goes first, while no profile exists.
    {
      name: 'fresh',
      testMatch: /profile-gate\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'chromium',
      testIgnore: /(profile-gate|pwa)\.spec\.ts/,
      dependencies: ['fresh'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    command: `pnpm exec tsx scripts/e2e-prepare.ts && pnpm exec next dev -p ${E2E_PORT}`,
    url: `http://localhost:${E2E_PORT}/sign-in`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_URL: '',
      NEXT_DIST_DIR: '.next-e2e',
      PGLITE_DIR: E2E_PGLITE_DIR,
      BETTER_AUTH_SECRET: E2E_SECRET,
      BETTER_AUTH_URL: `http://localhost:${E2E_PORT}`,
    },
  },
});
