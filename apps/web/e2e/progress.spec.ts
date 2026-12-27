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
