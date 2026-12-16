import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ storageState: 'e2e/.auth/owner.json' });

// e2e-prepare seeds "Overnight oats" (2 portions, 240 g rolled oats) for this week's Monday
// breakfast, eaten by the owner alone, so the list needs 120 g. The fake shop serves the oats
// category fixture, where Rolled Oats 1 kg costs R47.99.

const oatsLine = (page: Page) => page.getByRole('listitem', { name: 'Rolled oats', exact: true });
const total = (page: Page) => page.getByTestId('shop-total');

/** Links Rolled Oats 1 kg to the oats line through the picker, unless an earlier test already did. */
async function ensureLinked(page: Page) {
  await page.goto('/shop');
  const line = oatsLine(page);
  await expect(line).toBeVisible();
  const pick = line.getByRole('button', { name: 'Pick a product' });
  if ((await pick.count()) > 0) {
    await pick.click();
    await line.getByRole('button', { name: /Rolled Oats 1 kg.*R47\.99/ }).click();
  }
  await expect(line).toContainText('1 × Rolled Oats 1 kg');
}

/** Every visible control in `scope` is a full tap target on a 360 px phone. */
async function expectTapTargets(scope: Locator) {
  const controls = scope.locator('button, a, select, summary, input:not([type="hidden"])').filter({ visible: true });
  const count = await controls.count();
  expect(count).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    const label = (await control.getAttribute('aria-label')) ?? (await control.innerText().catch(() => ''));
    expect(box?.width, `width of ${label}`).toBeGreaterThanOrEqual(44);
    expect(box?.height, `height of ${label}`).toBeGreaterThanOrEqual(44);
  }
}

test("shows the week's oats and picks a product", async ({ page }) => {
  await page.goto('/shop');
  await expect(page.getByRole('heading', { name: 'Shop', level: 1 })).toBeVisible();
  const line = oatsLine(page);
  await expect(line).toContainText('120 g');
  await expect(total(page)).toHaveText('Total R0.00 · 1 line not priced');

  await line.getByRole('button', { name: 'Pick a product' }).click();
  const picker = line.getByRole('region', { name: 'Products for rolled oats' });
  const oats = picker.getByRole('button', { name: /Rolled Oats 1 kg.*R47\.99/ });
  await expect(oats).toBeVisible();
  await oats.click();

  await expect(line).toContainText('1 × Rolled Oats 1 kg');
  await expect(line.getByRole('button', { name: /^R47\.99/ })).toBeVisible();
  await expect(total(page)).toHaveText('Total R47.99');
  // Linked, it moves to its Woolworths aisle.
  await expect(page.getByRole('region', { name: 'Pantry' }).getByRole('listitem', { name: 'Rolled oats' })).toBeVisible();
});

test('ticks and already have', async ({ page }) => {
  await ensureLinked(page);
  const line = oatsLine(page);
  const bought = line.getByRole('checkbox', { name: 'Bought rolled oats' });
  const have = line.getByRole('checkbox', { name: 'Already have rolled oats' });

  // A ticked line stays in the total: it is what the trip costs.
  await bought.check();
  await expect(bought).toBeChecked();
  await page.reload();
  await expect(bought).toBeChecked();
  await expect(total(page)).toHaveText(/^Total R4\d\.\d\d$/);

  await have.check();
  await expect(have).toBeChecked();
  await expect(total(page)).toHaveText('Total R0.00');
  await expect(page.getByText(/not priced/)).toHaveCount(0);
  const lines = page.getByRole('region', { name: 'Pantry' }).locator(':scope > ul > li');
  await expect(lines.last()).toHaveAccessibleName('Rolled oats');

  await page.reload();
  await expect(have).toBeChecked();
  await have.uncheck();
  await bought.uncheck();
  await expect(have).not.toBeChecked();
  await expect(bought).not.toBeChecked();
  await expect(total(page)).toHaveText(/^Total R4\d\.\d\d$/);
});

test('types a price', async ({ page }) => {
  await ensureLinked(page);
  const line = oatsLine(page);
  await line.getByRole('button', { name: /^R\d+\.\d\d/ }).click();
  const form = line.getByRole('form', { name: 'Price of Rolled Oats 1 kg' });

  await form.getByLabel('Price (R)').fill('0');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(form.getByRole('alert')).toHaveText('Enter a price from R0.01 to R10,000.');

  await form.getByLabel('Price (R)').fill('45.50');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(line.getByRole('button', { name: /^R45\.50/ })).toBeVisible();
  await expect(total(page)).toHaveText('Total R45.50');
});

test('empty week links to the Week tab', async ({ page }) => {
  await page.goto('/shop');
  await page.getByRole('link', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/\/shop\?week=\d{4}-\d{2}-\d{2}$/);
  const monday = new URL(page.url()).searchParams.get('week') as string;
  const link = page.getByRole('link', { name: 'Plan meals on the Week tab first.' });
  await expect(link).toHaveAttribute('href', `/week?start=${monday}`);
  await expect(total(page)).toHaveCount(0);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/week\\?start=${monday}$`));
  await expect(page.getByRole('heading', { name: 'Week', level: 1 })).toBeVisible();
});

test('the Shop tab sits between Week and Meals', async ({ page }) => {
  await page.goto('/today');
  const tabs = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  await expect(tabs).toHaveText(['Today', 'Week', 'Shop', 'Meals', 'Progress']);
  await tabs.nth(2).click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(tabs.nth(2)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Shop', level: 1 })).toBeVisible();
});

test('every control is at least 44 by 44', async ({ page }) => {
  await ensureLinked(page);
  await expectTapTargets(page.locator('main'));
  await expectTapTargets(page.getByRole('navigation', { name: 'Main' }));

  const line = oatsLine(page);
  await line.getByRole('button', { name: /Rolled Oats 1 kg/ }).first().click();
  const picker = line.getByRole('region', { name: 'Products for rolled oats' });
  await expect(picker.getByRole('button', { name: 'Unlink' })).toBeVisible();
  await expectTapTargets(picker);
  await line.getByRole('button', { name: /Rolled Oats 1 kg/ }).first().click();
  await expect(picker).toHaveCount(0);

  await line.getByRole('button', { name: /^R\d+\.\d\d/ }).click();
  await expectTapTargets(line);
});

test('changes need a connection, and say so', async ({ page, context }) => {
  await ensureLinked(page);
  const line = oatsLine(page);
  const price = line.getByRole('button', { name: /^R\d+\.\d\d/ });
  await expect(price).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toHaveCount(1);
  await expect(price).toBeDisabled();
  await expect(line.getByRole('button', { name: /Rolled Oats 1 kg/ })).toBeDisabled();
  await expect(line.getByRole('checkbox', { name: 'Bought rolled oats' })).toBeDisabled();
  await expect(line.getByRole('checkbox', { name: 'Already have rolled oats' })).toBeDisabled();
  await context.setOffline(false);
  await expect(price).toBeEnabled();
});
