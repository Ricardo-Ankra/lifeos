import { expect, test, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

const photoOf = (page: Page) =>
  page.screenshot({ type: 'jpeg', quality: 50, clip: { x: 0, y: 0, width: 200, height: 150 } });

const foods = (page: Page) => page.getByRole('list', { name: 'Foods' });

/** Scans the fake label and saves it as "Cupboard muesli"; lands on the list with it just saved. */
async function scanCupboardMuesli(page: Page) {
  await page.goto('/meals/foods');
  await page.getByLabel('Photo of a nutrition label').setInputFiles({
    name: 'label.jpg',
    mimeType: 'image/jpeg',
    buffer: await photoOf(page),
  });
  const label = page.getByRole('region', { name: 'Label' });
  await label.getByLabel('Name', { exact: true }).fill('Cupboard muesli');
  await label.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved Cupboard muesli.');
}

async function deleteCupboardMuesli(page: Page) {
  await page.goto('/meals/foods');
  await foods(page).getByRole('link', { name: /Cupboard muesli/ }).click();
  await page.getByRole('button', { name: 'Delete food' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/meals\/foods$/);
  await expect(page.getByText('Cupboard muesli')).toHaveCount(0);
}

test('scans a label into My foods with its serving', async ({ page }) => {
  await setProfile(page);
  await page.goto('/meals');
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByLabel('Photo of a nutrition label').setInputFiles({
    name: 'label.jpg',
    mimeType: 'image/jpeg',
    buffer: await photoOf(page),
  });
  const label = page.getByRole('region', { name: 'Label' });
  await expect(label.getByLabel('Serving size (g)')).toHaveValue('45');
  await expect(label.getByLabel('Serving name')).toHaveValue('1 bowl');
  await expect(label.getByLabel('Servings')).toHaveCount(0);
  await label.getByLabel('Name', { exact: true }).fill('Cupboard muesli');
  await label.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved Cupboard muesli.');
  const row = foods(page).getByRole('link', { name: /Cupboard muesli/ });
  await expect(row).toContainText('label');
  await expect(row).toContainText('serving 1 bowl, 45 g');
  await deleteCupboardMuesli(page);
});

test('changes a food and deletes it', async ({ page }) => {
  await setProfile(page);
  await scanCupboardMuesli(page);
  await foods(page).getByRole('link', { name: /Cupboard muesli/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cupboard muesli' })).toBeVisible();
  await expect(page.getByLabel('Serving size (g)')).toHaveValue('45');
  await page.getByLabel('Serving size (g)').fill('50');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved Cupboard muesli.');
  await expect(foods(page).getByRole('link', { name: /Cupboard muesli/ })).toContainText('serving 1 bowl, 50 g');
  await deleteCupboardMuesli(page);
});

test('a saved serving is matched when typed', async ({ page }) => {
  await setProfile(page);
  await scanCupboardMuesli(page);
  try {
    await page.goto('/today');
    await page.getByRole('button', { name: 'Add food', expanded: false }).click();
    const typed = page.getByRole('form', { name: 'What did you eat?' });
    // The fake parser cannot express "2 bowls" (and guesses 100 g with no amount), so this only
    // checks the typed line is matched to the saved food. The serving maths is pinned by the prompt tests.
    await typed.getByLabel('What did you eat?').fill('Cupboard muesli');
    await typed.getByRole('button', { name: 'Work it out' }).click();
    const line = page.getByRole('list', { name: 'Ingredients' }).locator('> li').first();
    await expect(line).toContainText('label');
  } finally {
    await deleteCupboardMuesli(page);
  }
});

test('a kJ owner sees kJ on My foods', async ({ page }) => {
  try {
    await setProfile(page, 'kJ');
    await page.goto('/meals/foods');
    await page.getByLabel('Photo of a nutrition label').setInputFiles({
      name: 'label.jpg',
      mimeType: 'image/jpeg',
      buffer: await photoOf(page),
    });
    const label = page.getByRole('region', { name: 'Label' });
    await expect(label.getByLabel('Energy per 100 g (kJ)')).toHaveValue('1630');
    await label.getByLabel('Name', { exact: true }).fill('Cupboard muesli');
    await label.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved Cupboard muesli.');
    const row = foods(page).getByRole('link', { name: /Cupboard muesli/ });
    await expect(row).toContainText('kJ');
    await expect(foods(page)).not.toContainText('kcal');
    await row.click();
    await expect(page.getByLabel('Energy per 100 g (kJ)')).toHaveValue('1630');
    await expect(page.locator('main')).not.toContainText('kcal');
    await deleteCupboardMuesli(page);
  } finally {
    await setProfile(page);
  }
});

test('search filters the list', async ({ page }) => {
  await setProfile(page);
  await scanCupboardMuesli(page);
  try {
    await page.goto('/meals/foods');
    const search = page.getByRole('search', { name: 'Search foods' });
    await search.getByLabel('Search foods').fill('CUPBOARD');
    await search.getByRole('button', { name: 'Search' }).click();
    await expect(foods(page).getByRole('link', { name: /Cupboard muesli/ })).toBeVisible();
    await search.getByLabel('Search foods').fill('zzzz');
    await search.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('No food matches “zzzz”.')).toBeVisible();
  } finally {
    await deleteCupboardMuesli(page);
  }
});

test('a malformed or unknown food id is not found', async ({ page }) => {
  await page.goto('/meals/foods/not-an-id');
  await expect(page.getByText('This page could not be found.')).toBeVisible();
  await page.goto('/meals/foods/00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('This page could not be found.')).toBeVisible();
});
