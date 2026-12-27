import { expect, test } from '@playwright/test';
import { fillSettings } from './profile';

// Runs first, in the `fresh` project, while the database has no profile yet.
test.use({ storageState: 'e2e/.auth/owner.json' });

for (const screen of ['today', 'progress'] as const) {
  test(`${screen} asks for the profile first`, async ({ page }) => {
    await page.goto(`/${screen}`);
    await expect(page.getByText('Finish your profile so LifeOS can work out your burn.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Settings' })).toHaveAttribute('href', '/settings');
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('href', `/settings?from=${screen}`);
    await expect(page.getByRole('form')).toHaveCount(0);
  });
}

test('a complete profile with no goal asks for a goal', async ({ page }) => {
  await page.goto('/goal');
  await expect(page.getByText('Finish your profile so LifeOS can work out your burn.')).toBeVisible();

  await fillSettings(page);
  await expect(page.getByRole('region', { name: 'Goal' })).toContainText('No goal set yet.');
  await expect(page.getByLabel('Protein (g)')).toHaveAttribute('placeholder', 'Set your goal first');
  await expect(page.getByLabel('Minimum daily intake (kcal)')).toHaveAttribute('placeholder', /^\d+$/);

  for (const screen of ['today', 'progress']) {
    await page.goto(`/${screen}`);
    await expect(page.getByText('Set a goal so LifeOS can work out what to eat.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Set a goal' })).toHaveAttribute('href', '/goal?from=progress');
  }
});
