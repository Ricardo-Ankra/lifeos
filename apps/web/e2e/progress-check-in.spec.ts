import { expect, test, type Page } from '@playwright/test';
import { addDays, logDayFor } from '../src/domain/dates';
import { fillSettings } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });
// Each test sets two goals and two weigh-ins through the screens first.
test.describe.configure({ timeout: 60_000 });

let browserErrors: string[] = [];

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const choose = (page: Page, kind: string) => page.getByRole('radio', { name: kind }).check({ force: true });

async function maintain(page: Page, weightKg: string) {
  await page.goto('/goal');
  await choose(page, 'Maintain');
  await page.getByLabel('Weight to hold (kg)').fill(weightKg);
  await page.getByRole('button', { name: 'Use this goal' }).click();
  await expect(page).toHaveURL(/\/progress$/);
}

/** Yesterday's weight, then today's. */
async function weigh(page: Page, yesterday: string, today: string) {
  await page.goto('/progress');
  const form = page.getByRole('form', { name: 'Add weigh-in' });
  const rows = page.getByRole('list', { name: 'Weigh-ins' }).getByRole('listitem');
  for (const [i, [ago, kg]] of ([[1, yesterday], [0, today]] as const).entries()) {
    await form.getByLabel('Day').fill(addDays(logDayFor(new Date()), -ago));
    await form.getByLabel('Weight (kg)').fill(kg);
    await form.getByRole('button', { name: 'Save weigh-in' }).click();
    await expect(rows).toHaveCount(i + 1);
  }
}

// A goal to lose 1 kg from 80. Going by way of Maintain ends a wait an earlier test left.
test.beforeEach(async ({ page }) => {
  browserErrors = [];
  page.on('console', (m) => m.type() === 'error' && browserErrors.push(m.text()));
  page.on('pageerror', (e) => browserErrors.push(e.message));
  await fillSettings(page, 'kcal', '80');
  await maintain(page, '80');
  await page.goto('/goal');
  await choose(page, 'Lose fat');
  await page.getByLabel('Target weight (kg)').fill('79');
  await page.getByRole('button', { name: 'Use recommended' }).click();
  await expect(page).toHaveURL(/\/progress$/);
});

// The specs after this one expect no weigh-ins.
test.afterEach(async ({ page }) => {
  await page.goto('/progress');
  const remove = page.getByRole('button', { name: /^Delete weigh-in/ });
  for (let left = await remove.count(); left > 0; left -= 1) {
    await remove.first().click();
    await expect(remove).toHaveCount(left - 1);
  }
  expect(browserErrors).toEqual([]);
});

test('leaves a suggestion', async ({ page }) => {
  await weigh(page, '79', '78.9');
  const suggestion = card(page, 'You have reached 79 kg');
  await expect(suggestion).toContainText('Change your goal to Maintain and hold 79 kg?');
  await expect(card(page, 'Fat loss')).toContainText('You have reached 79 kg.');
  await expect(card(page, 'Fat loss')).not.toContainText('Change your goal to Maintain');

  await suggestion.getByRole('button', { name: 'Leave it' }).click();
  await expect(suggestion).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Left as it is. The next suggestion can come in 14 days.' })).toBeVisible();
  await expect(card(page, 'Fat loss')).toContainText('Change your goal to Maintain to hold it.');
  await page.reload();
  await expect(card(page, 'Fat loss')).toContainText('Change your goal to Maintain to hold it.');
  await expect(suggestion).toHaveCount(0);
});

test('accepts a suggestion on the Goal screen', async ({ page }) => {
  await weigh(page, '79', '78.9');
  await page.goto('/goal');
  await expect(page.getByRole('radio', { name: 'Lose fat' })).toBeChecked();
  const suggestion = card(page, 'You have reached 79 kg');
  await suggestion.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved. Your goal is up to date.' })).toBeVisible();
  await expect(suggestion).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Maintain' })).toBeChecked();
  await expect(page.getByLabel('Weight to hold (kg)')).toHaveValue('79');

  await page.goto('/progress');
  await expect(card(page, 'Maintenance')).toContainText('Holding 79 kg');
  await expect(page.getByRole('button', { name: 'Leave it' })).toHaveCount(0);
});

test('a page left open does not save what has changed since', async ({ page, context }) => {
  await weigh(page, '79', '78.9');
  const other = await context.newPage();
  await maintain(other, '78.5');
  await other.close();
  await card(page, 'You have reached 79 kg').getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This suggestion has changed since you opened the page.' })).toBeVisible();
  await expect(card(page, 'Maintenance')).toContainText('Holding 78.5 kg');
});

test('sends a drifted weight to the Goal screen', async ({ page }) => {
  await maintain(page, '80');
  await weigh(page, '76.5', '76.4');
  const suggestion = card(page, 'Your weight has moved');
  await expect(suggestion.getByRole('button', { name: 'Leave it' })).toBeVisible();
  await suggestion.getByRole('link', { name: 'Set a new goal' }).click();
  await expect(page).toHaveURL(/\/goal/);
  await expect(suggestion.getByRole('button', { name: 'Leave it' })).toBeVisible();
  await expect(suggestion.getByRole('link')).toHaveCount(0);
});

test('needs a connection, and fits at 360 px', async ({ page, context }) => {
  await weigh(page, '79', '78.9');
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  for (const path of ['/progress', '/goal']) {
    await page.goto(path);
    const suggestion = card(page, 'You have reached 79 kg');
    const accept = suggestion.getByRole('button', { name: 'Accept' });
    const leave = suggestion.getByRole('button', { name: 'Leave it' });
    await expect(accept).toBeEnabled();
    expect(await width()).toBeLessThanOrEqual(360);
    for (const button of [accept, leave]) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await context.setOffline(true);
    await expect(accept).toBeDisabled();
    await expect(leave).toBeDisabled();
    await expect(suggestion).toContainText('Answering needs a connection.');
    await context.setOffline(false);
    await expect(accept).toBeEnabled();
  }
});
