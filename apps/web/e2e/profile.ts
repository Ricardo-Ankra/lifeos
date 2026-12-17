import { expect, type Page } from '@playwright/test';

/** Sets the profile the screens need, through the Settings UI like the owner would. */
export async function setProfile(page: Page, unit: 'kcal' | 'kJ' = 'kcal'): Promise<void> {
  await page.goto('/settings');
  await page.getByLabel('Sex').selectOption('male');
  await page.getByLabel('Date of birth').fill('1990-12-15');
  await page.getByLabel('Height (cm)').fill('180');
  await page.getByLabel('Starting weight (kg)').fill('90');
  await page.getByLabel('Weekly fat-loss goal (kg)').fill('0.5');
  await page.getByRole('radio', { name: unit }).check({ force: true });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
}
