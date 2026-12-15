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

test('Today, Week and Progress show their last-loaded content offline, other screens show the offline page', async ({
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
  await expect(page.getByText('Today, Week and Progress show what was last loaded; changes need a connection.')).toBeVisible();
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

test('every day of a loaded week reads offline', async ({ page, context }) => {
  await setProfile(page);
  await page.goto('/week');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load was not controlled by the worker, so load it again to cache it.
  await page.reload();
  const days = page.getByRole('navigation', { name: 'Days' }).getByRole('link');
  await expect(days).toHaveCount(7);

  await context.setOffline(true);
  // The offline note shows once the page is running, so the tap below is handled in the page.
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  // Today is open; tap a day that is not.
  const openIndex = await days.evaluateAll((links) => links.findIndex((a) => a.getAttribute('aria-current') === 'date'));
  const other = days.nth(openIndex === 0 ? 1 : 0);
  const name = ((await other.getAttribute('aria-label')) ?? '').split(',')[0];
  expect(name).toMatch(/^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+$/);
  await other.click();

  const showsDay = async () => {
    await expect(page.getByRole('heading', { name: 'You’re offline.' })).toHaveCount(0);
    await expect(other).toHaveAttribute('aria-current', 'date');
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
    for (const slot of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
      await expect(page.getByRole('region', { name: slot })).toBeVisible();
    }
  };
  await showsDay();
  await expect(page).toHaveURL(/[?&]day=\d{4}-\d{2}-\d{2}$/);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);

  // Loading that address again offline still shows the day, from the saved week.
  await page.reload();
  await showsDay();
  await context.setOffline(false);
});
