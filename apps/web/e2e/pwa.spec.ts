import { expect, test, type Page } from '@playwright/test';
import { shopSeedDay } from '../src/db/e2e-seed';
import { logDayFor } from '../src/domain/dates';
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
  await expect(page.getByRole('region', { name: 'Balance' }).getByText(/kcal deficit today$/)).toBeVisible();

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

/** Opens `path`, then loads it again once the worker controls the page, so the worker saves it. */
async function loadForOffline(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
}

// e2e-prepare seeds "Overnight oats" (240 g rolled oats, 60 g steel cut oats) as a breakfast
// this week, so the Shop tab lists rolled oats. The tests below run in order and share it.
const oatsLine = (page: Page) => page.getByRole('listitem', { name: 'Rolled oats', exact: true });

test('the Shop tab reads offline', async ({ page, context }) => {
  await setProfile(page);
  await loadForOffline(page, '/shop');
  await expect(oatsLine(page)).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Shop', level: 1 })).toBeVisible();
  await expect(oatsLine(page)).toContainText('120 g');
  await context.setOffline(false);
});

test('a tick made offline syncs', async ({ page, context }) => {
  await setProfile(page);
  await loadForOffline(page, '/shop');
  const line = oatsLine(page);
  const bought = line.getByRole('checkbox', { name: 'Bought rolled oats' });
  await expect(bought).not.toBeChecked();

  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await expect(bought).toBeEnabled();
  await bought.check();
  await expect(line.getByText('waiting to sync')).toBeVisible();
  await expect(bought).toBeChecked();

  // The queue outlives a reload: the saved page still shows the tick waiting.
  await page.reload();
  await expect(line.getByText('waiting to sync')).toBeVisible();
  await expect(bought).toBeChecked();

  await context.setOffline(false);
  await expect(line.getByText('waiting to sync')).toHaveCount(0);
  await expect(bought).toBeChecked();
  await page.reload();
  await expect(bought).toBeChecked();
  await expect(line.getByText('waiting to sync')).toHaveCount(0);
});

// The brief asks for Today's seeded breakfast. No meal is seeded on today's date (a today-dated
// seed would change the totals today.spec checks), so this confirms the seeded breakfast on
// the Week tab instead, through the same queue. The seed lands on this week's Monday, or on
// Tuesday when today is Monday; a meal can only be confirmed once its day has come, so the
// test is skipped on a Monday, when the seed is still ahead.
test('a confirm made offline syncs', async ({ page, context }) => {
  const seedDay = shopSeedDay(new Date());
  test.skip(seedDay > logDayFor(new Date()), 'The seeded breakfast is tomorrow, so it cannot be confirmed yet.');
  await setProfile(page);
  await loadForOffline(page, `/week?day=${seedDay}`);
  const breakfast = page.getByRole('region', { name: 'Breakfast' });
  const row = breakfast.getByRole('button', { name: /Overnight oats/ });
  await expect(row).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await row.click();
  const confirm = breakfast.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(breakfast.getByText('waiting to sync').first()).toBeVisible();
  await expect(confirm).toBeDisabled();

  await context.setOffline(false);
  await expect(breakfast.getByText('waiting to sync')).toHaveCount(0);
  await expect(row).toContainText('Logged');
  await page.reload();
  await expect(breakfast.getByRole('button', { name: /Overnight oats/ })).toContainText('Logged');
});
