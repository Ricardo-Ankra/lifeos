// Test-only credentials for the throwaway e2e database. Never used outside Playwright.
export const TEST_OWNER = {
  email: 'owner@example.test',
  password: 'e2e-test-password-1',
  name: 'E2E Owner',
};
export const E2E_SECRET = 'e2e-only-secret-not-for-real-use-0123456789';
export const E2E_PORT = 3100;
export const E2E_PGLITE_DIR = '.data/e2e';
// The PWA run builds and starts the production server, so it has its own port and database.
export const PWA_PORT = 3200;
export const PWA_PGLITE_DIR = '.data/e2e-pwa';
