import { expect, test, type Page } from '@playwright/test';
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
    await expect(panel).toContainText('350 kcal logged without macros or fibre');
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
    await deleteFood(page, 'chicken breast');
  }
});

test('Week shows macros so far for this week', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  const name = '150 g chicken breast cooked';
  try {
    await page.getByRole('button', { name: 'Add food', expanded: false }).click();
    const typed = page.getByRole('form', { name: 'What did you eat?' });
    await typed.getByLabel('What did you eat?').fill(name);
    await typed.getByRole('button', { name: 'Work it out' }).click();
    await page.getByRole('button', { name: 'Log it' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`^Edit ${name}`) })).toBeVisible();

    await page.goto('/week');
    const soFar = page.getByRole('region', { name: 'Macros so far' });
    await expect(soFar.getByRole('heading', { level: 2 })).toHaveText(/^Macros so far \(/);
    await expect(soFar.getByRole('listitem').filter({ hasText: 'Protein' })).toContainText('on target');

    // A week that is all ahead has nothing to sum.
    for (let i = 0; i < 4; i++) {
      await page.getByRole('link', { name: 'Next week' }).click();
      await expect(page).toHaveURL(new RegExp(`start=`));
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Week' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Macros so far' })).toHaveCount(0);
  } finally {
    await page.goto('/today');
    const edit = page.getByRole('button', { name: new RegExp(`^Edit ${name}`) });
    if (await edit.count()) {
      await edit.first().click();
      await page.getByRole('button', { name: `Delete ${name}` }).click();
      // The Edit button goes as soon as the panel opens, so wait on the Delete button instead.
      await expect(page.getByRole('button', { name: `Delete ${name}` })).toHaveCount(0);
    }
    await deleteFood(page, 'chicken breast');
  }
});

test('a past day shows the macro bars without the Suggest button', async ({ page }) => {
  await setProfile(page);
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 3);
  await page.goto(`/today?day=${d.toISOString().slice(0, 10)}`);
  const panel = page.getByRole('region', { name: 'Macros' });
  await expect(panel.getByRole('meter', { name: /^Protein/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Suggest a meal' })).toHaveCount(0);
});

const SUGGEST_MEAL = 'Suggest test bowl';
const SUGGEST_FOODS = ['Suggest test muesli', 'Suggest test crunch'];

const photoOf = (page: Page) =>
  page.screenshot({ type: 'jpeg', quality: 50, clip: { x: 0, y: 0, width: 200, height: 150 } });

async function scanFood(page: Page, name: string) {
  await page.goto('/meals/foods');
  await page.getByLabel('Photo of a nutrition label').setInputFiles({
    name: 'label.jpg',
    mimeType: 'image/jpeg',
    buffer: await photoOf(page),
  });
  const label = page.getByRole('region', { name: 'Label' });
  await label.getByLabel('Name', { exact: true }).fill(name);
  await label.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText(`Saved ${name}.`);
}

async function deleteFood(page: Page, name: string) {
  await page.goto('/meals/foods');
  const link = page.getByRole('list', { name: 'Foods' }).getByRole('link', { name: new RegExp(name) });
  if ((await link.count()) === 0) return;
  await link.first().click();
  await page.getByRole('button', { name: 'Delete food' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/meals\/foods$/);
  await expect(page.getByText(name)).toHaveCount(0);
}

async function makeMeal(page: Page) {
  await page.goto('/meals/new');
  await page.getByLabel('Name').fill(SUGGEST_MEAL);
  await page.getByLabel('Makes').fill('1');
  await page.getByLabel('Ingredients').fill('150 g chicken breast cooked, 100 g basmati rice');
  await page.getByRole('button', { name: 'Work it out' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);
}

async function deleteMeal(page: Page) {
  await page.goto('/meals');
  const link = page.getByRole('link', { name: new RegExp(SUGGEST_MEAL) });
  if ((await link.count()) === 0) return;
  await link.first().click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/meals$/);
  await expect(page.getByRole('link', { name: new RegExp(SUGGEST_MEAL) })).toHaveCount(0);
}

/** Plans the test meal for today's dinner, on the Week tab's own day. */
async function planDinner(page: Page) {
  await page.goto('/week');
  const dinner = page.getByRole('region', { name: 'Dinner' });
  await dinner.getByRole('button', { name: 'Add to Dinner' }).click();
  const form = page.getByRole('form', { name: 'Add to Dinner' });
  const meal = form.getByRole('combobox', { name: 'Meal', exact: true });
  const value = await meal.evaluate(
    (select: HTMLSelectElement, name) => [...select.options].find((o) => o.text.startsWith(name))?.value ?? '',
    SUGGEST_MEAL,
  );
  await meal.selectOption(value);
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);
}

async function unplanDinner(page: Page) {
  await page.goto('/week');
  const rows = page.getByRole('region', { name: 'Dinner' }).getByRole('listitem').filter({ hasText: SUGGEST_MEAL });
  while ((await rows.count()) > 0) {
    const before = await rows.count();
    await rows.first().getByRole('button', { name: new RegExp(SUGGEST_MEAL) }).click();
    await rows.first().getByRole('button', { name: 'Remove' }).click();
    await expect(rows).toHaveCount(before - 1);
  }
}

async function setUp(page: Page) {
  await setProfile(page);
  for (const food of SUGGEST_FOODS) await scanFood(page, food);
  await makeMeal(page);
  await planDinner(page);
}

async function tearDown(page: Page) {
  await unplanDinner(page);
  await deleteMeal(page);
  for (const food of [...SUGGEST_FOODS, 'chicken breast', 'basmati rice']) await deleteFood(page, food);
}

test('suggests a meal from saved food, logs it instead of the planned dinner, and Undo brings dinner back', async ({
  page,
}) => {
  try {
    await setUp(page);
    await page.goto('/today');
    const macros = page.getByRole('region', { name: 'Macros' });
    const planned = page.getByRole('region', { name: 'Planned' }).getByRole('group', { name: 'Dinner' });
    await expect(planned.getByRole('button', { name: 'Confirm' })).toBeVisible();

    await macros.getByRole('button', { name: 'Suggest a meal' }).click();
    await expect(macros.getByRole('radio', { name: /^Instead of your dinner:/ })).toBeChecked();
    await expect(macros.getByText(/^For /)).toBeVisible();
    await macros.getByRole('button', { name: 'Log this' }).first().click();

    await expect(macros.getByText(/^Logged /)).toBeVisible();
    await expect(macros.getByText('Instead of your dinner.')).toBeVisible();
    await expect(planned.getByRole('button', { name: 'Confirm' })).toHaveCount(0);

    // Suggesting again keeps the Undo for what was just logged.
    await macros.getByRole('button', { name: 'Suggest a meal' }).click();
    await expect(macros.getByRole('button', { name: 'Undo' })).toBeVisible();

    await macros.getByRole('button', { name: 'Undo' }).click();
    await expect(macros.getByText(/^Removed /)).toBeVisible();
    await expect(planned.getByRole('button', { name: 'Confirm' })).toBeVisible();
  } finally {
    await page.goto('/today');
    await tearDown(page);
  }
});

test('suggesting on top of what is planned leaves less room than instead of it', async ({ page }) => {
  try {
    await setUp(page);
    await page.goto('/today');
    const macros = page.getByRole('region', { name: 'Macros' });
    await macros.getByRole('button', { name: 'Suggest a meal' }).click();
    const header = macros.getByText(/^For /);
    await expect(header).toBeVisible();
    const kcalOf = async () => Number(/^For ([\d,]+) /.exec(await header.innerText())?.[1].replace(',', ''));
    const instead = await kcalOf();

    await macros.getByRole('radio', { name: 'On top of what’s planned' }).check();
    await expect(macros.getByRole('radio', { name: 'On top of what’s planned' })).toBeChecked();
    await expect.poll(kcalOf).toBeLessThan(instead);
  } finally {
    await tearDown(page);
  }
});

test('Ask AI shows ideas and logging one saves its foods', async ({ page }) => {
  const meal = 'Chicken and rice';
  const foods = ['chicken breast', 'basmati rice'];
  const listed = (name: string) =>
    page.getByRole('list', { name: 'Foods' }).getByRole('link', { name: new RegExp(name, 'i') });
  try {
    await setProfile(page);
    await page.goto('/meals/foods');
    await expect(page.getByText(/chicken breast/i)).toHaveCount(0);

    await page.goto('/today');
    const macros = page.getByRole('region', { name: 'Macros' });
    await macros.getByRole('button', { name: 'Suggest a meal' }).click();
    await macros.getByRole('button', { name: 'Ask AI for something else' }).click();
    const card = macros.getByRole('listitem').filter({ hasText: meal });
    await expect(card.getByText('AI idea')).toBeVisible();

    await page.goto('/meals/foods');
    await expect(page.getByText(/chicken breast/i)).toHaveCount(0);

    await page.goto('/today');
    await macros.getByRole('button', { name: 'Suggest a meal' }).click();
    await macros.getByRole('button', { name: 'Ask AI for something else' }).click();
    await card.getByRole('button', { name: 'Log this' }).click();
    await expect(macros.getByText(/^Logged /)).toBeVisible();

    await page.goto('/meals/foods');
    await expect(listed('chicken breast')).toHaveCount(1);
  } finally {
    await page.goto('/today');
    const edit = page.getByRole('button', { name: new RegExp(`^Edit ${meal}`) });
    if (await edit.count()) {
      await edit.first().click();
      await page.getByRole('button', { name: `Delete ${meal}` }).click();
      await expect(page.getByRole('button', { name: `Delete ${meal}` })).toHaveCount(0);
    }
    for (const food of foods) await deleteFood(page, food);
  }
});
