import { expect, type Page } from '@playwright/test';
import { addDays, logDayFor } from '../src/domain/dates';

/** Fills in the profile through the Settings UI like the owner would. Sets no goal. */
export async function fillSettings(page: Page, unit: 'kcal' | 'kJ' = 'kcal', weightKg = '90'): Promise<void> {
  await page.goto('/settings');
  await page.getByLabel('Sex').selectOption('male');
  await page.getByLabel('Date of birth').fill('1990-12-15');
  await page.getByLabel('Height (cm)').fill('180');
  await page.getByLabel('Starting weight (kg)').fill(weightKg);
  await page.getByRole('radio', { name: unit }).check({ force: true });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
}

/** Sets the profile and the goal of 0.5 kg a week the screens need, through the UI like the owner would. */
export async function setProfile(page: Page, unit: 'kcal' | 'kJ' = 'kcal'): Promise<void> {
  await fillSettings(page, unit);
  const goal = page.getByRole('region', { name: 'Goal' });
  await expect(goal).toBeVisible();
  if ((await goal.innerText()).includes(', 0.5 kg a week')) return;

  await page.goto('/goal');
  const weightNow = Number(/Weight now ([\d.]+) kg/.exec(await page.getByText('Weight now').innerText())?.[1]);
  const target = 80;
  await page.getByRole('radio', { name: 'Lose fat' }).check({ force: true });
  await page.getByLabel('Target weight (kg)').fill(String(target));
  // Fourteen days for each kg is exactly 0.5 kg a week.
  await page.getByLabel('My date').fill(addDays(logDayFor(new Date()), (weightNow - target) * 14));
  await expect(page.getByRole('region', { name: 'Your date' })).toContainText('0.5 kg a week');
  await page.getByRole('button', { name: 'Use my date' }).click();
  await expect(page).toHaveURL(/\/progress$/);
}
