import { expect, test } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

test('builds a meal and fixes a line', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Meals' }).click();
  await expect(page).toHaveURL(/\/meals$/);
  await page.getByRole('link', { name: 'New meal' }).click();

  await page.getByLabel('Name').fill('Chicken rice bowl');
  await page.getByLabel('Makes').fill('2');
  await page.getByLabel('Ingredients').fill('200 g chicken breast, 100 g basmati rice, 40 g sweet chilli sauce');
  await page.getByRole('button', { name: 'Work it out' }).click();

  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);
  const rows = page.getByRole('list', { name: 'Ingredients' }).locator('> li');
  await expect(rows).toHaveCount(3);
  const sauce = rows.filter({ hasText: 'sweet chilli sauce' });
  await expect(sauce.getByText('estimate', { exact: true })).toBeVisible();
  await expect(page.getByText('339 kcal')).toBeVisible();

  await sauce.getByRole('button').first().click();
  await sauce.getByText('Label values', { exact: true }).click();
  // The form starts with the estimate, ready to change.
  await expect(sauce.getByText('These are estimated values.', { exact: false })).toBeVisible();
  await expect(sauce.getByLabel('Energy per 100 g (kcal)')).toHaveValue('250');
  await expect(sauce.getByLabel('Protein (g)')).toHaveValue('5');
  await expect(sauce.getByLabel('Carbs (g)')).toHaveValue('40');
  await expect(sauce.getByLabel('Fat (g)')).toHaveValue('8');
  // Each problem is shown, also when the next one is only the fibre.
  await sauce.getByLabel('Energy per 100 g (kcal)').fill('5000');
  await sauce.getByRole('button', { name: 'Save label values' }).click();
  await expect(sauce.getByRole('alert')).toBeVisible();
  await sauce.getByLabel('Energy per 100 g (kcal)').fill('300');
  await sauce.getByLabel('Fibre (g)').fill('140');
  await sauce.getByRole('button', { name: 'Save label values' }).click();
  await expect(sauce.getByRole('alert')).toHaveText('Fibre per 100 g must be between 0 and 100 g.');
  await expect(sauce.getByRole('alert')).toBeVisible();
  await sauce.getByLabel('Fibre (g)').fill('2');
  await sauce.getByLabel('Protein (g)').fill('1');
  await sauce.getByLabel('Carbs (g)').fill('60');
  await sauce.getByLabel('Fat (g)').fill('0');
  await sauce.getByRole('button', { name: 'Save label values' }).click();
  await expect(sauce.getByText('label', { exact: true })).toBeVisible();
  await expect(page.getByText('349 kcal')).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Meals' }).click();
  await expect(page.getByRole('link', { name: /Chicken rice bowl/ }).first()).toBeVisible();
});

test('keeps the text when a line cannot be read', async ({ page }) => {
  await setProfile(page);
  await page.goto('/meals/new');
  await page.getByLabel('Name').fill('Just salt');
  await page.getByLabel('Ingredients').fill('salt');
  await page.getByRole('button', { name: 'Work it out' }).click();

  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);
  const row = page.getByRole('list', { name: 'Ingredients' }).locator('> li').first();
  await expect(row.getByText('needs fixing', { exact: true })).toBeVisible();
  await expect(page.getByText('Not counted until fixed: salt')).toBeVisible();
});
