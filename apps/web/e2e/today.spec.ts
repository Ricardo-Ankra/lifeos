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

  // Add food opens in place; the manual kcal form is folded under "Enter kcal yourself".
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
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
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Mystery');
  await addFood.getByRole('button', { name: 'Add food' }).click();
  await expect(addFood.getByRole('alert')).toContainText('Enter an amount above 0');
  await expect(addFood.getByLabel('Name')).toHaveValue('Mystery');
});

test('logs typed food', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');

  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const typed = page.getByRole('form', { name: 'What did you eat?' });
  await expect(typed.getByLabel('What did you eat?')).toBeFocused();
  await typed.getByLabel('What did you eat?').fill('2 egg, 50 g bread');
  await typed.getByRole('button', { name: 'Work it out' }).click();

  const lines = page.getByRole('list', { name: 'Ingredients' });
  await expect(lines.locator('> li')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Nutrition' })).toContainText('269 kcal');
  await page.getByRole('button', { name: 'Log it' }).click();

  await expect(eaten).toHaveText('269 kcal');
  const entry = page.getByRole('listitem').filter({ hasText: '2 egg, 50 g bread' });
  await expect(entry).toBeVisible();
  await expect(typed.getByLabel('What did you eat?')).toHaveValue('');

  await page.getByRole('button', { name: /^Edit 2 egg, 50 g bread/ }).click();
  await page.getByRole('button', { name: 'Delete 2 egg, 50 g bread' }).click();
  await expect(eaten).toHaveText('0 kcal');
});

test('logs a saved meal', async ({ page }) => {
  await setProfile(page);
  await page.goto('/meals/new');
  await page.getByLabel('Name').fill('Chicken wrap');
  await page.getByLabel('Makes').fill('1');
  await page.getByLabel('Ingredients').fill('200 g chicken breast, 50 g tortilla wrap');
  await page.getByRole('button', { name: 'Work it out' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);

  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const saved = page.getByRole('form', { name: 'Log a saved meal' });
  await saved.getByLabel('Meal').selectOption({ label: 'Chicken wrap' });
  await saved.getByLabel('Portions').fill('1.5');
  await saved.getByRole('button', { name: 'Log meal' }).click();

  await expect(eaten).toHaveText('506 kcal');
  const entry = page.getByRole('listitem').filter({ hasText: 'Chicken wrap, 1.5 portions' });
  await expect(entry).toBeVisible();
  await expect(entry.getByText('estimate', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /^Edit Chicken wrap, 1.5 portions/ }).click();
  await page.getByRole('button', { name: 'Delete Chicken wrap, 1.5 portions' }).click();
  await expect(eaten).toHaveText('0 kcal');
});
