import { expect, test } from '@playwright/test';

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('visiting /today lands on /sign-in', async ({ page }) => {
    await page.goto('/today');
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test.describe('signed in', () => {
  test.use({ storageState: 'e2e/.auth/owner.json' });

  test('saves the profile, warns on a steep goal, enforces the floor, and persists', async ({ page }) => {
    await page.goto('/settings');
    await page.getByLabel('Sex').selectOption('male');
    await page.getByLabel('Date of birth').fill('1990-12-15');
    await page.getByLabel('Height (cm)').fill('180');
    await page.getByLabel('Starting weight (kg)').fill('90');
    await page.getByLabel('Weekly fat-loss goal (kg)').fill('1.0');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.getByText('That is more than 1% of your body weight a week. It may cost muscle; consider a smaller goal.'),
    ).toBeVisible();

    // No reload: the defaults must refresh after the first save.
    await expect(page.getByLabel('Protein (g)')).toHaveAttribute('placeholder', /^\d+$/);

    await page.getByLabel('Minimum daily intake (kcal)').fill('1000');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'cannot be below' })).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Sex')).toHaveValue('male');
    await expect(page.getByLabel('Date of birth')).toHaveValue('1990-12-15');
    await expect(page.getByLabel('Height (cm)')).toHaveValue('180');
    await expect(page.getByLabel('Starting weight (kg)')).toHaveValue('90');
    await expect(page.getByLabel('Weekly fat-loss goal (kg)')).toHaveValue('1');
    await expect(page.getByLabel('Minimum daily intake (kcal)')).toHaveValue('');
    await expect(page.getByLabel('Minimum daily intake (kcal)')).toHaveAttribute('placeholder', /^\d+$/);
  });
});
