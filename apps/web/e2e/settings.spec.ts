import { expect, test } from '@playwright/test';
import { setProfile } from './profile';

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('visiting /today lands on /sign-in', async ({ page }) => {
    await page.goto('/today');
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test.describe('signed in', () => {
  test.use({ storageState: 'e2e/.auth/owner.json' });

  test('saves the profile, shows the goal, enforces the floor, and persists', async ({ page }) => {
    await setProfile(page);
    await page.goto('/settings?from=week');
    const goal = page.getByRole('region', { name: 'Goal' });
    await expect(goal).toContainText(/Fat loss to 80 kg by \d+ \w+ \d{4}, 0.5 kg a week\./);
    await expect(goal.getByRole('link', { name: 'Change goal' })).toHaveAttribute('href', '/goal?from=settings&tab=week');
    await page.getByLabel('Starting weight (kg)').fill('91');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();

    // No reload: the defaults must refresh after the first save.
    await expect(page.getByLabel('Protein (g)')).toHaveAttribute('placeholder', /^\d+$/);

    await page.getByLabel('Minimum daily intake (kcal)').fill('1000');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'cannot be below' })).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Sex')).toHaveValue('male');
    await expect(page.getByLabel('Date of birth')).toHaveValue('1990-12-15');
    await expect(page.getByLabel('Height (cm)')).toHaveValue('180');
    await expect(page.getByLabel('Starting weight (kg)')).toHaveValue('91');
    await expect(page.getByLabel('Minimum daily intake (kcal)')).toHaveValue('');
    await expect(page.getByLabel('Minimum daily intake (kcal)')).toHaveAttribute('placeholder', /^\d+$/);
  });

  test('the goal link comes back to Settings, and Settings to its tab', async ({ page }) => {
    await page.goto('/settings?from=week');
    await page.getByRole('link', { name: 'Change goal' }).click();
    await expect(page.getByRole('heading', { name: 'Goal', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page).toHaveURL(/\/settings\?from=week$/);
  });

  test('manages the household', async ({ page }) => {
    await page.goto('/settings');
    const household = page.getByRole('region', { name: 'Household' });
    await expect(household.getByText('You', { exact: true })).toBeVisible();
    await expect(household.getByText('1.0 portion')).toBeVisible();

    await household.getByRole('button', { name: 'Add someone' }).click();
    await household.getByLabel('Name').fill('Sam');
    await household.getByLabel('Portion').fill('0.8');
    await household.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(household.getByText('Sam', { exact: true })).toBeVisible();
    await expect(household.getByText('0.8 portion')).toBeVisible();

    await household.getByRole('button', { name: 'Add someone' }).click();
    await household.getByLabel('Name').fill('sam');
    await household.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(household.getByText('You already have someone with that name.')).toBeVisible();
    await household.getByRole('button', { name: 'Cancel' }).click();

    await household.getByRole('button', { name: 'Edit Sam' }).click();
    await household.getByLabel('Portion').fill('0.7');
    await household.getByRole('button', { name: 'Save' }).click();
    await expect(household.getByText('0.7 portion')).toBeVisible();

    await household.getByRole('button', { name: 'Edit You' }).click();
    await household.getByLabel('Portion').fill('1.2');
    await household.getByRole('button', { name: 'Save' }).click();
    await expect(household.getByText('1.2 portion')).toBeVisible();
    await household.getByRole('button', { name: 'Edit You' }).click();
    await household.getByLabel('Portion').fill('1.0');
    await household.getByRole('button', { name: 'Save' }).click();
    await expect(household.getByText('1.0 portion')).toBeVisible();

    await household.getByRole('button', { name: 'Edit Sam' }).click();
    await household.getByRole('button', { name: 'Delete' }).click();
    await expect(household.getByText('Remove Sam?')).toBeVisible();
    await household.getByRole('button', { name: 'Remove for good' }).click();
    // The row is in edit mode until the removal is saved, so wait for it to go.
    await expect(household.getByRole('button', { name: 'Remove for good' })).toHaveCount(0);
    await expect(household.getByText('Sam', { exact: true })).toHaveCount(0);
  });
});
