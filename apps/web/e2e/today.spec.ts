import { expect, test } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

test('logs food and a workout, edits and deletes the food, and the balance follows', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await expect(page.getByText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) \d{1,2} [A-Z][a-z]{2}$/)).toBeVisible();

  const eaten = page.locator('dt:has-text("Eaten") + dd');
  const burnt = page.locator('dt:has-text("Burnt") + dd');
  await expect(eaten).toHaveText('0 kcal');

  // Add food opens its form in place, with the name field ready.
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await expect(addFood.getByLabel('Name')).toBeFocused();
  await addFood.getByLabel('Name').fill('Oats');
  await addFood.getByLabel('Energy (kcal)').fill('350');
  await addFood.getByRole('button', { name: 'Add food' }).click();
  await expect(eaten).toHaveText('350 kcal');
  await expect(page.getByRole('listitem').filter({ hasText: 'Oats' })).toBeVisible();
  await expect(addFood.getByLabel('Name')).toHaveValue('');

  const burntBefore = await burnt.innerText();
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  const addWorkout = page.getByRole('form', { name: 'Add workout' });
  await addWorkout.getByLabel('Name').fill('Run');
  await addWorkout.getByLabel('Energy burnt (kcal)').fill('500');
  await addWorkout.getByLabel('Minutes').fill('45');
  await addWorkout.getByRole('button', { name: 'Add workout' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Run' })).toBeVisible();
  await expect(burnt).toHaveText(/^about [\d,]+ kcal$/);
  await expect(burnt).not.toHaveText(burntBefore);

  await page.getByRole('button', { name: 'Edit Oats' }).click();
  const edit = page.getByRole('form', { name: 'Edit Oats' });
  await expect(edit.getByLabel('Energy (kcal)')).toHaveValue('350');
  await edit.getByLabel('Energy (kcal)').fill('400');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(eaten).toHaveText('400 kcal');

  // Delete sits inside the row's edit panel.
  await page.getByRole('button', { name: 'Edit Oats' }).click();
  await page.getByRole('button', { name: 'Delete Oats' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Oats' })).toHaveCount(0);
  await expect(eaten).toHaveText('0 kcal');
});

test('shows the problem under the field and keeps what was typed', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Mystery');
  await addFood.getByRole('button', { name: 'Add food' }).click();
  await expect(addFood.getByRole('alert')).toContainText('Enter an amount above 0');
  await expect(addFood.getByLabel('Name')).toHaveValue('Mystery');
});
