import { expect, test } from '@playwright/test';
import { PWA_STORAGE_STATE } from './test-owner';
import { setProfile } from './profile';

test.use({ storageState: PWA_STORAGE_STATE });

test('serves an installable manifest', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);
  const manifest = await res.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/today');
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
});

test('Today and Progress show their last-loaded content offline, other screens show the offline page', async ({
  page,
  context,
}) => {
  await setProfile(page);
  await page.goto('/today');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load was not controlled by the worker, so load both screens again to cache them.
  await page.reload();
  await expect(page.locator('dt:has-text("Eaten")')).toBeVisible();
  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();

  await context.setOffline(true);

  await page.goto('/today');
  await expect(page.locator('dt:has-text("Eaten")')).toBeVisible();
  await expect(page.locator('dt:has-text("Remaining")')).toBeVisible();

  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'You’re offline.' })).toBeVisible();
  await expect(page.getByText('Today and Progress show what was last loaded; changes need a connection.')).toBeVisible();
});

test('Week loads offline after one online visit, and its Add buttons are disabled', async ({ page, context }) => {
  await setProfile(page);
  // The Add buttons show because e2e-prepare seeds one meal for this run.
  await page.goto('/week');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load was not controlled by the worker, so load it again to cache it.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Week', level: 1 })).toBeVisible();

  await context.setOffline(true);
  await page.goto('/week');
  await expect(page.getByRole('heading', { name: 'Week', level: 1 })).toBeVisible();
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  for (const name of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
    await expect(page.getByRole('button', { name: `Add to ${name}` })).toBeDisabled();
  }
});
