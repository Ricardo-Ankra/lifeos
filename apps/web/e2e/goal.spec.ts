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
  await choose(page, 'Lose fat');
});

const inDays = (n: number) => addDays(logDayFor(new Date()), n);
const target = (page: Page) => page.getByLabel('Target weight (kg)');
const date = (page: Page) => page.getByLabel('My date');
const choose = (page: Page, kind: string) => page.getByRole('radio', { name: kind }).check({ force: true });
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
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBeLessThanOrEqual(360);
  await choose(page, 'Maintain');
  await expect(card(page, 'Maintain')).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(360);
  await choose(page, 'Build muscle');
  await target(page).fill('82');
  await date(page).fill(inDays(56));
  await expect(card(page, 'Your date')).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(360);
});

test('keeps what was typed when switching kinds', async ({ page }) => {
  await target(page).fill('72');
  await date(page).fill(inDays(56));
  await choose(page, 'Build muscle');
  await expect(target(page)).not.toHaveValue('72');
  await choose(page, 'Lose fat');
  await expect(target(page)).toHaveValue('72');
  await expect(date(page)).toHaveValue(inDays(56));
});

test('maintains', async ({ page }) => {
  await choose(page, 'Maintain');
  await expect(page.getByLabel('Weight to hold (kg)')).toHaveValue('80');
  await expect(date(page)).toHaveCount(0);
  await expect(card(page, 'Maintain')).toContainText('Hold 80 kg');
  await expect(card(page, 'Maintain')).toContainText('Burn');
  await expect(page.getByText('Workouts add to what you can eat that day.')).toBeVisible();
  await page.getByRole('button', { name: 'Use this goal' }).click();
  await expect(page).toHaveURL(/\/progress$/);
  await expect(card(page, 'Maintenance')).toContainText('Holding 80 kg');
  await expect(card(page, 'Maintenance')).toContainText('Now 80 kg.');

  await page.goto('/today');
  await expect(page.getByText(/Target: match your burn/).first()).toBeVisible();
  await expect(page.getByText('To finish')).toHaveCount(0);
  await page.goto('/week');
  await expect(page.getByText(/Target: match your burn/).first()).toBeVisible();
  await expect(page.getByText('To finish')).toHaveCount(0);
  await page.goto('/settings');
  await expect(card(page, 'Goal')).toContainText('Maintenance, holding 80 kg.');

  await page.goto('/goal');
  await expect(page.getByRole('radio', { name: 'Maintain' })).toBeChecked();
  await page.getByLabel('Weight to hold (kg)').fill('72');
  await expect(page.getByText('That is more than 3 kg from your weight now (80 kg).')).toBeVisible();
  await expect(card(page, 'Maintain')).toHaveCount(0);
});

test('builds muscle', async ({ page }) => {
  await choose(page, 'Build muscle');
  await target(page).fill('80');
  await expect(page.getByText('Choose a target at least 0.5 kg above your weight now (80 kg).')).toBeVisible();
  await target(page).fill('82');
  await expect(card(page, 'Recommended')).toContainText('0.25% a week');
  await expect(card(page, 'Recommended')).toContainText('Surplus');
  await expect(card(page, 'Recommended')).not.toContainText('Deficit');
  await expect(page.getByText('The surplus only builds muscle alongside strength training.')).toBeVisible();
  await page.getByRole('button', { name: 'Use recommended' }).click();
  await expect(page).toHaveURL(/\/progress$/);
  await expect(card(page, 'Muscle gain')).toContainText('80 kg, 0% there');
  await page.goto('/today');
  await expect(page.getByText(/Target 220/).first()).toBeVisible();
});

test('a workout on a maintenance day clears a suggestion made for less', async ({ page }) => {
  await choose(page, 'Maintain');
  await page.getByRole('button', { name: 'Use this goal' }).click();
  await expect(page).toHaveURL(/\/progress$/);
  await page.goto('/today');
  const macros = card(page, 'Macros');
  const suggest = macros.getByRole('button', { name: 'Suggest a meal' });
  const left = macros.getByText(/^For [\d,]+ kcal/);
  const kcalLeft = async () => Number(/^For ([\d,]+) /.exec(await left.innerText())?.[1].replace(',', ''));
  await suggest.click();
  await expect(left).toBeVisible();
  const before = await kcalLeft();

  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  const add = page.getByRole('form', { name: 'Add workout' });
  await add.getByLabel('Name').fill('Rowing');
  await add.getByLabel('Burnt (kcal)').fill('500');
  await add.getByLabel('Minutes').fill('45');
  await add.getByRole('button', { name: 'Add workout' }).click();
  await expect(page.getByRole('button', { name: /^Edit Rowing/ })).toBeVisible();
  await expect(left).toHaveCount(0);
  await suggest.click();
  await expect(left).toBeVisible();
  expect(await kcalLeft()).toBeGreaterThan(before + 300);

  // Taking it off leaves less to eat, so what was made for more goes too.
  await page.getByRole('button', { name: /^Edit Rowing/ }).click();
  await page.getByRole('button', { name: 'Delete Rowing' }).click();
  await expect(page.getByRole('button', { name: /^Edit Rowing/ })).toHaveCount(0);
  await expect(left).toHaveCount(0);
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
