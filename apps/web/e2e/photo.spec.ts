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
  // The input is cleared after each pick, which is what lets the same photo fire change again.
  await expect(typed.getByLabel('Photo of your food')).toHaveValue('');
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
  try {
    await expect(page.getByRole('button', { name: 'Snap a photo' })).toBeDisabled();
    await expect(page.getByText('Needs a connection')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('the button reads Reading the photo while the photo is worked out', async ({ page }) => {
  const typed = await openAddFood(page);
  const jpeg = await photoOf(page);
  await page.route('**/today', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await typed.getByLabel('Photo of your food').setInputFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.getByRole('button', { name: 'Reading the photo' })).toBeDisabled();
  await expect(page.getByRole('list', { name: 'Ingredients' })).toBeVisible();
});

test('typing after a photo and Change logs the typed text', async ({ page }) => {
  const typed = await openAddFood(page);
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  const jpeg = await photoOf(page);
  await typed.getByLabel('Photo of your food').setInputFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.getByRole('list', { name: 'Ingredients' })).toBeVisible();
  await page.getByRole('button', { name: 'Change' }).click();
  await typed.getByLabel('What did you eat?').fill('2 egg, 50 g bread');
  await typed.getByRole('button', { name: 'Work it out' }).click();
  await expect(page.getByRole('list', { name: 'Ingredients' }).locator('> li')).toHaveCount(2);
  await page.getByRole('button', { name: 'Log it' }).click();
  await expect(eaten).toHaveText('269 kcal');
  await expect(page.getByRole('listitem').filter({ hasText: '2 egg, 50 g bread' })).toBeVisible();
  await page.getByRole('button', { name: /^Edit 2 egg, 50 g bread/ }).click();
  await page.getByRole('button', { name: 'Delete 2 egg, 50 g bread' }).click();
  await expect(eaten).toHaveText('0 kcal');
});
