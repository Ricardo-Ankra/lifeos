import { expect, test } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

test('every tab has Settings in the same place', async ({ page }) => {
  await setProfile(page);
  for (const tab of ['today', 'week', 'shop', 'meals', 'progress']) {
    await page.goto(`/${tab}`);
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute(
      'href',
      `/settings?from=${tab}`,
    );
  }
});

test('Settings goes back to the tab it came from', async ({ page }) => {
  await setProfile(page);
  await page.goto('/shop');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\?from=shop$/);
  await page.getByRole('link', { name: 'Back to Shop' }).click();
  await expect(page).toHaveURL(/\/shop$/);
});
