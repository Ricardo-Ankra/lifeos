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
    await expect(page.getByText('Photos need a connection.')).toBeVisible();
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
  await expect(page.getByRole('button', { name: 'Snap a photo' })).toBeDisabled();
  await expect(page.getByText('Reading', { exact: true })).toBeVisible();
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

async function pickLabel(page: Page, note: string) {
  const typed = await openAddFood(page);
  await typed.getByLabel('What did you eat?').fill(note);
  const jpeg = await photoOf(page);
  await typed.getByLabel('Photo of your food').setInputFiles({ name: 'label.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  return page.getByRole('region', { name: 'Label' });
}

test('logs a label at two servings', async ({ page }) => {
  const label = await pickLabel(page, 'label');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(label.getByLabel('Name')).toHaveValue('Test muesli');
  await expect(label.getByText('1 serving = 45 g')).toBeVisible();
  await label.getByLabel('Servings').fill('2');
  await expect(label.getByLabel('Total')).toContainText('351 kcal');
  await label.getByRole('button', { name: 'Log it' }).click();

  await expect(eaten).toHaveText('351 kcal');
  const entry = page.getByRole('listitem').filter({ hasText: 'Test muesli, 90 g' });
  await expect(entry).toBeVisible();
  await expect(entry).not.toContainText('estimate');
  await page.getByRole('button', { name: /^Edit Test muesli, 90 g/ }).click();
  await page.getByRole('button', { name: 'Delete Test muesli, 90 g' }).click();
  await expect(eaten).toHaveText('0 kcal');
});

test('grams override servings', async ({ page }) => {
  const label = await pickLabel(page, 'label');
  await label.getByLabel('or grams').fill('30');
  await expect(label.getByLabel('Total')).toContainText('117 kcal');
});

test('a per-serving label with no serving size asks for the figures', async ({ page }) => {
  const label = await pickLabel(page, 'per serving label');
  await expect(label.getByText('Check these figures against the label.')).toBeVisible();
  await expect(label.getByLabel('Energy per 100 g (kcal)')).toHaveValue('');
  await expect(label.getByLabel('Servings')).toHaveCount(0);
  await expect(label.getByRole('button', { name: 'Log it' })).toBeDisabled();
  await label.getByLabel('Energy per 100 g (kcal)').fill('389');
  await label.getByLabel('Protein (g)').fill('10');
  await label.getByLabel('Carbs (g)').fill('60');
  await label.getByLabel('Fat (g)').fill('8');
  await label.getByLabel('or grams').fill('50');
  await expect(label.getByText('Check these figures against the label.')).toHaveCount(0);
  await expect(label.getByRole('button', { name: 'Log it' })).toBeEnabled();
});

test('a logged label food is reused when typed', async ({ page }) => {
  const label = await pickLabel(page, 'label');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await label.getByRole('button', { name: 'Log it' }).click();
  await expect(eaten).toHaveText('176 kcal');
  const typed = page.getByRole('form', { name: 'What did you eat?' });
  await typed.getByLabel('What did you eat?').fill('50 g Test muesli');
  await typed.getByRole('button', { name: 'Work it out' }).click();
  const line = page.getByRole('list', { name: 'Ingredients' }).locator('> li').first();
  await expect(line).toContainText('label');
  await page.getByRole('button', { name: 'Log it' }).click();
  await expect(eaten).toHaveText('371 kcal');
  for (const name of ['50 g Test muesli', 'Test muesli, 45 g']) {
    await page.getByRole('button', { name: new RegExp(`^Edit ${name}`) }).click();
    await page.getByRole('button', { name: `Delete ${name}` }).click();
  }
  await expect(eaten).toHaveText('0 kcal');
});

test('out-of-range servings and grams explain themselves', async ({ page }) => {
  const label = await pickLabel(page, 'label');
  const logIt = label.getByRole('button', { name: 'Log it' });
  await label.getByLabel('Servings').fill('25');
  await expect(label.getByText('Choose 0.1 to 20 servings.')).toBeVisible();
  await expect(logIt).toBeDisabled();
  await label.getByLabel('Servings').fill('');
  await expect(label.getByText('Choose 0.1 to 20 servings.')).toHaveCount(0);
  await label.getByLabel('Servings').fill('1');
  await label.getByLabel('or grams').fill('6000');
  await expect(label.getByText('Enter an amount above 0, up to 5,000 g.')).toBeVisible();
  await expect(logIt).toBeDisabled();
});

test('a kJ owner sees and logs the label in kJ', async ({ page }) => {
  try {
    await setProfile(page, 'kJ');
    await page.goto('/today');
    await page.getByRole('button', { name: 'Add food', expanded: false }).click();
    const typed = page.getByRole('form', { name: 'What did you eat?' });
    await typed.getByLabel('What did you eat?').fill('label');
    await typed.getByLabel('Photo of your food').setInputFiles({ name: 'label.jpg', mimeType: 'image/jpeg', buffer: await photoOf(page) });
    const label = page.getByRole('region', { name: 'Label' });
    await expect(label.getByText(/1,?630 kJ/)).toBeVisible();
    await expect(label.getByLabel('Energy per 100 g (kJ)')).toHaveValue('1630');
    // A wrong energy figure is explained in kJ, never in kcal.
    await label.getByText('Change figures').click();
    await label.getByLabel('Energy per 100 g (kJ)').fill('5000');
    await expect(label.getByRole('alert')).toHaveText('Enter energy from 0 up to 3,974 kJ per 100 g.');
    await label.getByLabel('Energy per 100 g (kJ)').fill('1630');
    await expect(label.getByRole('alert')).toHaveCount(0);
    await label.getByLabel('Servings').fill('2');
    const total = label.getByLabel('Total');
    await expect(total).toContainText(/1,46\d kJ/);
    const shown = (await total.textContent())!.match(/[\d,]+ kJ/)![0];
    await label.getByRole('button', { name: 'Log it' }).click();
    // What is logged matches the total that was shown, in whole kJ.
    await expect(page.locator('dt:has-text("Eaten") + dd')).toHaveText(shown);
    await page.getByRole('button', { name: /^Edit Test muesli, 90 g/ }).click();
    await page.getByRole('button', { name: 'Delete Test muesli, 90 g' }).click();
    await expect(page.locator('dt:has-text("Eaten") + dd')).toHaveText('0 kJ');
  } finally {
    await setProfile(page);
  }
});
