import { expect, test, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

const photoOf = (page: Page) =>
  page.screenshot({ type: 'jpeg', quality: 50, clip: { x: 0, y: 0, width: 200, height: 150 } });

const foods = (page: Page) => page.getByRole('list', { name: 'Foods' });
const macros = (page: Page) => page.getByRole('region', { name: 'Macros', exact: true });
const fibreRow = (page: Page) => macros(page).getByRole('listitem').filter({ hasText: 'Fibre' });
const fibreMeter = (page: Page) => macros(page).getByRole('meter', { name: /^Fibre/ });

async function deleteEntry(page: Page, name: string) {
  const edit = page.getByRole('button', { name: new RegExp(`^Edit ${name}`) });
  if ((await edit.count()) === 0) return;
  await edit.first().click();
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  // The Edit button goes as soon as the panel opens, so wait on the Delete button instead.
  await expect(page.getByRole('button', { name: `Delete ${name}` })).toHaveCount(0);
}

async function deleteSaved(page: Page, name: string) {
  await page.goto('/meals/foods');
  const link = foods(page).getByRole('link', { name: new RegExp(name) });
  if ((await link.count()) === 0) return;
  await link.first().click();
  await page.getByRole('button', { name: 'Delete food' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/meals\/foods$/);
  await expect(page.getByText(name)).toHaveCount(0);
}

test('types the fibre on a label, logs it, and Today follows', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await expect(fibreMeter(page)).toHaveAttribute('aria-valuenow', '0');
  try {
    await page.getByRole('button', { name: 'Add food', expanded: false }).click();
    const typed = page.getByRole('form', { name: 'What did you eat?' });
    await typed.getByLabel('What did you eat?').fill('label');
    await typed.getByLabel('Photo of your food').setInputFiles({
      name: 'label.jpg',
      mimeType: 'image/jpeg',
      buffer: await photoOf(page),
    });
    const label = page.getByRole('region', { name: 'Label' });
    await expect(label.getByLabel('Total')).toContainText('Fibre not known');
    await label.getByText('Change figures').click();
    // The comma a South African phone types.
    await label.getByLabel('Fibre (g)').fill('10,7');
    await label.getByLabel('or grams').fill('90');
    await expect(label.getByLabel('Total')).toContainText(/Fibre 10 g$/);
    await label.getByRole('button', { name: 'Log it' }).click();

    await expect(fibreMeter(page)).toHaveAttribute('aria-valuenow', '10');
    await expect(fibreRow(page)).toContainText(/Fibre10 \/ \d+ g/);

    await page.getByText('Enter kcal yourself', { exact: true }).click();
    const addFood = page.getByRole('form', { name: 'Add food' });
    await addFood.getByLabel('Name').fill('Oats');
    await addFood.getByLabel('Energy (kcal)').fill('350');
    await addFood.getByRole('button', { name: 'Log food' }).click();
    await expect(fibreRow(page)).toContainText(/at least 10 \/ \d+ g/);
    await expect(fibreMeter(page)).toHaveAttribute('aria-valuetext', /^at least 10 of \d+ g$/);
    await expect(macros(page)).toContainText('350 kcal logged without macros or fibre');

    await page.getByRole('button', { name: /^Edit Oats/ }).click();
    const edit = page.getByRole('form', { name: 'Edit Oats' });
    await edit.getByText('Macros and day').click();
    await edit.getByLabel('Fibre (g)').fill('6');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(fibreRow(page)).toContainText(/Fibre16 \/ \d+ g/);
    await expect(macros(page)).toContainText('350 kcal logged without macros');
    await expect(macros(page)).not.toContainText('fibre');
  } finally {
    await page.goto('/today');
    await deleteEntry(page, 'Oats');
    await deleteEntry(page, 'Test muesli, 90 g');
    await expect(fibreMeter(page)).toHaveAttribute('aria-valuenow', '0');
    await deleteSaved(page, 'Test muesli');
  }
});

test('a food without a figure says so in My foods until one is typed', async ({ page }) => {
  const name = 'Fibre test muesli';
  await setProfile(page);
  await page.goto('/meals/foods');
  try {
    await page.getByLabel('Photo of a nutrition label').setInputFiles({
      name: 'label.jpg',
      mimeType: 'image/jpeg',
      buffer: await photoOf(page),
    });
    const label = page.getByRole('region', { name: 'Label' });
    await label.getByLabel('Name', { exact: true }).fill(name);
    await label.getByRole('button', { name: 'Save' }).click();
    const row = foods(page).getByRole('link', { name: new RegExp(name) });
    await expect(row).toContainText('no fibre figure');

    await row.click();
    await expect(page.getByLabel('Fibre (g)')).toHaveValue('');
    await page.getByLabel('Fibre (g)').fill('8');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText(`Saved ${name}.`);
    await expect(row).toBeVisible();
    await expect(row).not.toContainText('no fibre figure');
    await row.click();
    await expect(page.getByLabel('Fibre (g)')).toHaveValue('8');
  } finally {
    await deleteSaved(page, name);
  }
});

test('Settings takes a fibre target', async ({ page }) => {
  const box = page.getByLabel('Fibre (g)');
  const save = async (value: string) => {
    await page.goto('/settings');
    await box.fill(value);
    await page.getByRole('button', { name: 'Save' }).click();
  };
  const saved = page.getByRole('status').filter({ hasText: 'Saved.' });
  await setProfile(page);
  await page.goto('/settings');
  await expect(box).toHaveValue('');
  expect(Number(await box.getAttribute('placeholder'))).toBeGreaterThanOrEqual(25);
  try {
    await save('27,5');
    // Next.js keeps an empty alert of its own on the page.
    const alert = page.getByRole('alert').filter({ hasText: 'Fibre' });
    await expect(alert).toHaveText('Fibre must be a whole number from 1 to 100 g.');
    await save('40');
    await expect(saved).toBeVisible();
    await page.goto('/today');
    await expect(fibreRow(page)).toContainText('/ 40 g');
    await page.goto('/goal');
    await expect(page.getByText(/fibre 40 g/).first()).toBeVisible();
  } finally {
    await save('');
    await expect(saved).toBeVisible();
  }
});
