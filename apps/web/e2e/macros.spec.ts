import { expect, test } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

test('Today shows macros eaten against target and follows a log', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  const panel = page.getByRole('region', { name: 'Macros' });
  const protein = panel.getByRole('meter', { name: /^Protein/ });
  await expect(protein).toHaveAttribute('aria-valuenow', '0');
  await expect(panel).not.toContainText('logged without macros');

  try {
    await page.getByRole('button', { name: 'Add food', expanded: false }).click();
    const typed = page.getByRole('form', { name: 'What did you eat?' });
    await typed.getByLabel('What did you eat?').fill('150 g chicken breast cooked');
    await typed.getByRole('button', { name: 'Work it out' }).click();
    await page.getByRole('button', { name: 'Log it' }).click();
    await expect(page.getByRole('button', { name: /^Edit 150 g chicken breast cooked/ })).toBeVisible();
    await expect.poll(async () => Number(await protein.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
    await expect(panel.getByRole('listitem').filter({ hasText: 'Protein' })).toContainText(/ g left$/);

    await page.getByText('Enter kcal yourself', { exact: true }).click();
    const addFood = page.getByRole('form', { name: 'Add food' });
    await addFood.getByLabel('Name').fill('Oats');
    await addFood.getByLabel('Energy (kcal)').fill('350');
    await addFood.getByRole('button', { name: 'Log food' }).click();
    await expect(panel).toContainText('350 kcal logged without macros');
    await expect(page.getByRole('button', { name: /^Edit Oats/ })).toBeVisible();
  } finally {
    for (const name of ['Oats', '150 g chicken breast cooked']) {
      const edit = page.getByRole('button', { name: new RegExp(`^Edit ${name}`) });
      if (await edit.count()) {
        await edit.first().click();
        await page.getByRole('button', { name: `Delete ${name}` }).click();
        // The Edit button goes as soon as the panel opens, so wait on the Delete button instead.
        await expect(page.getByRole('button', { name: `Delete ${name}` })).toHaveCount(0);
      }
    }
    // The last delete has landed once the macros are back to nothing.
    await expect(protein).toHaveAttribute('aria-valuenow', '0');
  }
});
