// Test-only identity for the throwaway e2e database. Never used outside Playwright.
export const TEST_OWNER = {
  email: 'owner@example.test',
  name: 'E2E Owner',
};
// Fake Google values: the sign-in button is built but nothing ever reaches Google.
export const E2E_GOOGLE_CLIENT_ID = 'e2e-fake-client-id';
export const E2E_GOOGLE_CLIENT_SECRET = 'e2e-fake-client-secret';
// Sessions are seeded by scripts/e2e-prepare.ts and saved here for the specs to reuse.
export const STORAGE_STATE = 'e2e/.auth/owner.json';
export const PWA_STORAGE_STATE = 'e2e/.auth/owner-pwa.json';
export const E2E_SECRET = 'e2e-only-secret-not-for-real-use-0123456789';
export const E2E_PORT = 3100;
export const E2E_PGLITE_DIR = '.data/e2e';
// The PWA run builds and starts the production server, so it has its own port and database.
export const PWA_PORT = 3200;
export const PWA_PGLITE_DIR = '.data/e2e-pwa';
