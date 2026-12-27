import { expect, test, type Page } from '@playwright/test';
import { addDays, formatDate, logDayFor } from '../src/domain/dates';
import { fillSettings } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

let browserErrors: string[] = [];
test.afterEach(() => expect(browserErrors).toEqual([]));

// 80 kg, so 72 kg is 8 weeks away at 1 kg a week. The database has no weigh-ins this early in the run.
test.beforeEach(async ({ page }) => {
  browserErrors = [];
  page.on('console', (m) => m.type() === 'error' && browserErrors.push(m.text()));
  page.on('pageerror', (e) => browserErrors.push(e.message));
  await fillSettings(page, 'kcal', '80');
  await page.goto('/goal');
  await expect(page.getByText('Weight now 80 kg (your starting weight)')).toBeVisible();
});

const inDays = (n: number) => addDays(logDayFor(new Date()), n);
const target = (page: Page) => page.getByLabel('Target weight (kg)');
const date = (page: Page) => page.getByLabel('My date');
const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('shows the recommended pace beside the owner’s own date', async ({ page }) => {
  await target(page).fill('72');
  await date(page).fill(inDays(56));
  await expect(page.getByText('8 weeks from today')).toBeVisible();
  await expect(card(page, 'Recommended')).toContainText('0.7% a week, 0.56 kg at first');
  await expect(card(page, 'Recommended')).toContainText('620 kcal a day');
  await expect(card(page, 'Your date')).toContainText('1 kg a week');
  await expect(card(page, 'Your date')).toContainText('1,100 kcal a day');
  await expect(card(page, 'Your date')).toContainText('Faster than 1% of your weight a week.');
  await expect(page.getByText('Both plans eat the same because food is already at your minimum')).toBeVisible();

  await page.getByText('Where these figures come from').click();
  await expect(page.getByRole('link', { name: 'Garthe 2011' })).toBeVisible();
});

test('reads a decimal comma, and explains a target that is too low', async ({ page }) => {
  await target(page).fill('72,5');
  await date(page).fill(''); // a goal set earlier in the run fills this in
  await expect(card(page, 'Recommended')).toBeVisible();
  await expect(card(page, 'Your date')).toHaveCount(0);
  await target(page).fill('40');
  await expect(page.getByText('The lowest healthy target for your height is 60 kg.')).toBeVisible();
  await expect(card(page, 'Recommended')).toHaveCount(0);
});

test('offers the earliest date when the owner’s is too soon', async ({ page }) => {
  await target(page).fill('72');
  await date(page).fill(inDays(14));
  const earliest = formatDate(inDays(56));
  await expect(page.getByText(`That needs more than 1 kg a week. The earliest date is ${earliest}.`)).toBeVisible();
  await expect(card(page, 'Your date')).toHaveCount(0);
  await page.getByRole('button', { name: `Use ${earliest}` }).click();
  await expect(date(page)).toHaveValue(inDays(56));
  await expect(card(page, 'Your date')).toBeVisible();
});

test('nothing scrolls sideways at 360 px', async ({ page }) => {
  await target(page).fill('72');
  await date(page).fill(inDays(56));
  await expect(card(page, 'Your date')).toBeVisible();
  await page.getByText('Where these figures come from').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('using the owner’s date sets the target on Today', async ({ page }) => {
  await target(page).fill('72,5');
  await date(page).fill(inDays(53)); // 7.5 kg takes 52.5 days at 1 kg a week
  await page.getByRole('button', { name: 'Use my date' }).click();
  await expect(page).toHaveURL(/\/progress$/);
  const goal = card(page, 'Fat loss');
  await expect(goal).toContainText('80 kg, 0% there');
  await expect(goal).toContainText(`Target ${formatDate(inDays(53))}.`);
  await expect(goal.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  await page.goto('/today');
  await expect(page.getByText(/Target 1,090/).first()).toBeVisible();

  await page.goto('/progress');
  await goal.getByRole('link', { name: 'Change goal' }).click();
  await expect(target(page)).toHaveValue('72.5');
  await expect(date(page)).toHaveValue(inDays(53));
  await page.getByRole('link', { name: 'Back to Progress' }).click();
  await expect(page).toHaveURL(/\/progress$/);
});
