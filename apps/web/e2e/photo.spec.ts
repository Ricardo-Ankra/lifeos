import { expect, test, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

const photoOf = (page: Page) =>
  page.screenshot({ type: 'jpeg', quality: 50, clip: { x: 0, y: 0, width: 200, height: 150 } });

async function openAddFood(page: Page) {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  return page.getByRole('form', { name: 'What did you eat?' });
}

test('logs a meal from a photo', async ({ page }) => {
  const typed = await openAddFood(page);
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');
  const jpeg = await photoOf(page);
  await typed.getByLabel('Photo of your food').setInputFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: jpeg });

  await expect(page.getByRole('list', { name: 'Ingredients' }).locator('> li')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Nutrition' })).toContainText('269 kcal');
  await page.getByRole('button', { name: 'Log it' }).click();

  await expect(eaten).toHaveText('269 kcal');
  await expect(page.getByRole('listitem').filter({ hasText: 'egg, bread' })).toBeVisible();
  await page.getByRole('button', { name: /^Edit egg, bread/ }).click();
  await page.getByRole('button', { name: 'Delete egg, bread' }).click();
  await expect(eaten).toHaveText('0 kcal');
});

test('a photo with nothing in it says so and keeps the note', async ({ page }) => {
  const typed = await openAddFood(page);
  await typed.getByLabel('What did you eat?').fill('nothing');
  const jpeg = await photoOf(page);
  await typed.getByLabel('Photo of your food').setInputFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(typed.getByRole('alert')).toContainText("Couldn't see any food or a label in that photo.");
  await expect(typed.getByLabel('What did you eat?')).toHaveValue('nothing');
});

test('the same photo can be picked twice', async ({ page }) => {
  const typed = await openAddFood(page);
  const jpeg = await photoOf(page);
  const file = { name: 'plate.jpg', mimeType: 'image/jpeg', buffer: jpeg };
  await typed.getByLabel('Photo of your food').setInputFiles(file);
  const list = page.getByRole('list', { name: 'Ingredients' });
  await expect(list).toBeVisible();
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(list).toHaveCount(0);
  await page.getByRole('form', { name: 'What did you eat?' }).getByLabel('Photo of your food').setInputFiles(file);
  await expect(list).toBeVisible();
});

test('snap a photo is disabled offline', async ({ page, context }) => {
  await openAddFood(page);
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Snap a photo' })).toBeDisabled();
  await expect(page.getByText('Needs a connection')).toBeVisible();
  await context.setOffline(false);
});
