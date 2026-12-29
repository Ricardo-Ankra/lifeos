import { expect, test } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

function daysAgo(n: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

test('weigh-ins show their 7-day averages, the strip and the trend', async ({ page }) => {
  await setProfile(page);
  await page.goto('/progress');
  await expect(page.getByLabel('Week forecast')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();

  const form = page.getByRole('form', { name: 'Add weigh-in' });
  for (const [n, kg] of [[3, '90'], [2, '89'], [1, '88']] as const) {
    await form.getByLabel('Day').fill(daysAgo(n));
    await form.getByLabel('Weight (kg)').fill(kg);
    await form.getByRole('button', { name: 'Save weigh-in' }).click();
    await expect(page.getByRole('list', { name: 'Weigh-ins' }).getByRole('listitem')).toHaveCount(4 - n);
  }

  const rows = page.getByRole('list', { name: 'Weigh-ins' }).getByRole('listitem');
  await expect(rows.nth(0)).toContainText('88 kg');
  await expect(rows.nth(0)).toContainText('7-day average 89.0 kg');
  await expect(rows.nth(1)).toContainText('7-day average 89.5 kg');
  await expect(rows.nth(2)).toContainText('7-day average 90.0 kg');
  await expect(page.getByRole('img', { name: /Seven-day average weight/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Past weeks' }).getByText('No food logged')).toHaveCount(4);
});

test('rejects a weight out of range under the field', async ({ page }) => {
  await setProfile(page);
  await page.goto('/progress');
  const form = page.getByRole('form', { name: 'Add weigh-in' });
  await form.getByLabel('Weight (kg)').fill('5');
  await form.getByRole('button', { name: 'Save weigh-in' }).click();
  await expect(form.getByRole('alert')).toContainText('Weight must be from 30 to 300 kg.');
});

test('an InBody reading is saved with a weigh-in', async ({ page }) => {
  await setProfile(page);
  await page.goto('/progress');
  const form = page.getByRole('form', { name: 'Add weigh-in' });
  const first = page.getByRole('list', { name: 'Weigh-ins' }).getByRole('listitem').first();

  await form.getByLabel('Weight (kg)').fill('90');
  await form.getByLabel('Body fat (%)').fill('20');
  await form.getByLabel('Skeletal muscle (kg)').fill('40');
  await form.getByRole('button', { name: 'Save weigh-in' }).click();
  await expect(first).toContainText('90 kg, 20% fat, 40 kg muscle');

  // The same day again, weight only: the scan stays.
  await expect(form.getByLabel('Body fat (%)')).toHaveValue('');
  await form.getByLabel('Weight (kg)').fill('89,5');
  await form.getByRole('button', { name: 'Save weigh-in' }).click();
  await expect(first).toContainText('89.5 kg, 20% fat, 40 kg muscle');

  // Later specs expect no reading.
  await first.getByRole('button', { name: /Delete weigh-in/ }).click();
  await expect(first).not.toContainText('fat');
});

test('a weekly number is set, counted and removed', async ({ page }) => {
  await setProfile(page);
  await page.goto('/progress');
  const panel = page.getByRole('region', { name: 'Consistency' });
  const form = panel.getByRole('form', { name: 'Weekly number' });
  await panel.getByRole('button', { name: 'Set a weekly number' }).click();
  await form.getByLabel('Workouts a week').fill('14');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Change' })).toBeFocused();

  const counted = panel.getByText(/^\d+ of 14 workouts this week$/);
  await expect(counted).toBeVisible();
  // Earlier specs share the database, so the count starts where they left it.
  const before = Number((await counted.innerText()).split(' ')[0]);
  await page.goto('/today');
  await expect(page.getByText(`${before} of 14 workouts this week`)).toBeVisible();

  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  const add = page.getByRole('form', { name: 'Add workout' });
  await add.getByRole('combobox', { name: 'Activity' }).selectOption('Walking');
  await add.getByLabel('Minutes').fill('20');
  await add.getByRole('button', { name: 'Add workout' }).click();
  await expect(page.getByText(`${before + 1} of 14 workouts this week`)).toBeVisible();

  await page.goto('/progress');
  await expect(panel.getByText(`${before + 1} of 14 workouts this week`)).toBeVisible();
  await panel.getByRole('button', { name: 'Change' }).click();
  await form.getByLabel('Workouts a week').fill('15');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choose a whole number from 1 to 14.');
  await expect(form.getByLabel('Workouts a week')).toHaveValue('15');

  // Only the latest refusal shows.
  await page.route('**/progress', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await form.getByRole('button', { name: 'Remove the number' }).click();
  await expect(form.getByRole('alert')).toHaveText("Couldn't do that right now. Try again in a moment.");
  await expect(form.getByLabel('Workouts a week')).not.toHaveAttribute('aria-invalid');
  await page.unroute('**/progress');
  await form.getByLabel('Workouts a week').fill('0');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choose a whole number from 1 to 14.');

  await form.getByRole('button', { name: 'Remove the number' }).click();
  await expect(panel.getByRole('button', { name: 'Set a weekly number' })).toBeFocused();
  await expect(panel.getByText(`${before + 1} ${before === 0 ? 'workout' : 'workouts'} this week`)).toBeVisible();

  // Later specs expect no walk.
  await page.goto('/today');
  await page.getByRole('button', { name: 'Edit Walking' }).click();
  await page.getByRole('button', { name: 'Delete Walking' }).click();
  await expect(page.getByRole('button', { name: 'Edit Walking' })).toHaveCount(0);
});
