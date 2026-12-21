import { expect, test } from '@playwright/test';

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
