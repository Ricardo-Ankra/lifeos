import { expect, test } from '@playwright/test';
import { E2E_GOOGLE_CLIENT_ID, E2E_PORT, STORAGE_STATE } from './test-owner';

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('shows only the Google button', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'LifeOS' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await expect(page.getByLabel('Password')).toHaveCount(0);
  });

  test("sends the owner to Google's account chooser", async ({ page }) => {
    // Nothing leaves the machine: Google's host is answered with a stub page.
    await page.route('https://accounts.google.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<p>stub</p>' }),
    );
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await page.waitForURL(/accounts\.google\.com/);
    const url = new URL(page.url());
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('client_id')).toBe(E2E_GOOGLE_CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(
      `http://localhost:${E2E_PORT}/api/auth/callback/google`,
    );
  });

  test('explains a refused account', async ({ page }) => {
    await page.goto('/sign-in?error=not_allowed');
    await expect(page.getByRole('alert')).toHaveText("That Google account isn't allowed here.");
  });

  test('explains a cancelled sign-in and lets the owner retry', async ({ page }) => {
    // Nothing leaves the machine: Google's host is answered with a stub page.
    await page.route('https://accounts.google.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<p>stub</p>' }),
    );
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await page.waitForURL(/accounts\.google\.com/);
    const state = new URL(page.url()).searchParams.get('state');
    expect(state).toBeTruthy();
    // Play Google's part: send the browser back to the real callback as if the owner pressed Cancel.
    await page.goto(
      `/api/auth/callback/google?error=access_denied&state=${encodeURIComponent(state!)}`,
    );
    await expect(page).toHaveURL(/\/sign-in\?error=access_denied(&|$)/);
    await expect(page.getByRole('alert')).toHaveText(
      "Google sign-in didn't work. Please try again.",
    );
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  });
});

test.describe('signed in', () => {
  test.use({ storageState: STORAGE_STATE });

  test('skips sign-in when already signed in', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page).toHaveURL(/\/today$/);
  });
});
