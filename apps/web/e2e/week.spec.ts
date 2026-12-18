import { expect, test, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

const MEAL = 'Week test oats';

/** Builds the one-portion test meal through the Meals screens, once per run. */
async function ensureMeal(page: Page) {
  await page.goto('/meals');
  if ((await page.getByRole('link', { name: new RegExp(MEAL) }).count()) > 0) return;
  await page.goto('/meals/new');
  await page.getByLabel('Name').fill(MEAL);
  await page.getByLabel('Makes').fill('1');
  await page.getByLabel('Ingredients').fill('100 g oats');
  await page.getByRole('button', { name: 'Work it out' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);
}

/** Opens the Week tab, then the week after this one, so Today's balance is never touched. */
async function openNextWeek(page: Page) {
  await page.goto('/today');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Week' }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByRole('heading', { name: 'Week', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/\/week\?start=\d{4}-\d{2}-\d{2}$/);
}

const dayLinks = (page: Page) => page.getByRole('navigation', { name: 'Days' }).getByRole('link');
async function openDay(page: Page, index: number) {
  await dayLinks(page).nth(index).click();
  await expect(dayLinks(page).nth(index)).toHaveAttribute('aria-current', 'date');
}
const slot = (page: Page, name: string) => page.getByRole('region', { name });
const planned = (page: Page, slotName: string) =>
  slot(page, slotName).getByRole('listitem').filter({ hasText: MEAL });

/** Plans the test meal in a slot on the given days of the shown week, for everyone ticked by default. */
async function plan(page: Page, slotName: string, days: RegExp[]) {
  await slot(page, slotName).getByRole('button', { name: `Add to ${slotName}` }).click();
  const form = page.getByRole('form', { name: `Add to ${slotName}` });
  const meal = form.getByRole('combobox', { name: 'Meal', exact: true });
  const value = await meal.evaluate(
    (select: HTMLSelectElement, name) => [...select.options].find((o) => o.text.startsWith(name))?.value ?? '',
    MEAL,
  );
  await meal.selectOption(value);
  // Each day chip is a full tap target at 360 px: the checkbox covers the whole chip.
  const chips = form.getByRole('group', { name: 'Days' }).getByRole('checkbox');
  await expect(chips).toHaveCount(7);
  for (const chip of await chips.all()) {
    const box = await chip.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  for (const day of days) await form.getByRole('checkbox', { name: day }).check();
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);
}

/** Removes every copy of the test meal from a slot on the shown day. */
async function removeAll(page: Page, slotName: string) {
  const rows = planned(page, slotName);
  while ((await rows.count()) > 0) {
    const before = await rows.count();
    await rows.first().getByRole('button', { name: new RegExp(MEAL) }).click();
    await rows.first().getByRole('button', { name: 'Remove' }).click();
    await expect(rows).toHaveCount(before - 1);
  }
}

test('plans a meal on two days and copies the week', async ({ page }) => {
  await setProfile(page);
  await ensureMeal(page);
  await openNextWeek(page);

  // Monday is chosen in a week that does not hold today.
  await expect(dayLinks(page).nth(0)).toHaveAttribute('aria-current', 'date');
  // Each day in the strip is a full tap target at 360 px.
  await expect(dayLinks(page)).toHaveCount(7);
  for (const link of await dayLinks(page).all()) {
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }

  // The forecast strip is headed with the week's dates and projects the week from the plan.
  const strip = page.getByRole('region', { name: 'Week forecast' });
  const range = (await page.locator('main header p').innerText()).trim();
  expect(range).toMatch(/^\d{1,2}( [A-Z][a-z]{2})? to \d{1,2} [A-Z][a-z]{2}$/);
  await expect(strip.getByRole('heading', { level: 2 })).toHaveText(range);
  const projected = strip.locator('dt:text-is("Projected") + dd');
  await expect(projected).toHaveText(/^[\d,]+( over, against| of) [\d,]+ deficit$/);
  const projectedBefore = await projected.innerText();

  // The day header counts against the goal intake. For this profile that is below the minimum,
  // so a muted line names the minimum beneath it.
  const header = page.getByText(/^[\d,]+ of [\d,]+ kcal$/).filter({ visible: true });
  await expect(header).toHaveCount(1);
  await expect(header).toHaveText(/^0 of [\d,]+ kcal$/);
  await expect(page.getByText(/^Your minimum is [\d,]+ kcal\.$/).filter({ visible: true })).toHaveCount(1);
  const headerBefore = await header.innerText();

  await plan(page, 'Breakfast', [/^Monday/, /^Tuesday/]);
  // A day ahead counts at least the goal intake, so one small breakfast moves the day's total
  // but cannot make Projected any better.
  await expect(header).not.toHaveText(headerBefore);
  await expect(projected).toHaveText(projectedBefore);

  const row = planned(page, 'Breakfast');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('You');
  await expect(row).not.toContainText('portions');
  const energy = (await row.getByText(/^[\d,]+ kcal$/).innerText()).trim();
  expect(energy).toMatch(/^[\d,]+ kcal$/);

  // The strip carries the meal on Monday and Tuesday, and nothing on Wednesday.
  await expect(dayLinks(page).nth(0)).toHaveAccessibleName(new RegExp(`^Monday .*, ${energy}$`));
  await expect(dayLinks(page).nth(1)).toHaveAccessibleName(new RegExp(`^Tuesday .*, ${energy}$`));
  await expect(dayLinks(page).nth(2)).toHaveAccessibleName(/^Wednesday .*, nothing planned$/);
  // Every day of the week is in the page; only the open one shows.
  await expect(page.getByText(`${energy.replace(/ kcal$/, '')} of `).filter({ visible: true })).toHaveCount(1);

  await openDay(page, 1);
  await expect(planned(page, 'Breakfast')).toHaveCount(1);

  // A week ahead of that is empty, so it offers last week's plan.
  await expect(page.getByRole('button', { name: 'Copy last week' })).toHaveCount(0);
  const first = page.url();
  await page.getByRole('link', { name: 'Next week' }).click();
  await expect(page).not.toHaveURL(first);
  await page.getByRole('button', { name: 'Copy last week' }).click();
  await expect(page.getByRole('button', { name: 'Copy last week' })).toHaveCount(0);
  await expect(planned(page, 'Breakfast')).toHaveCount(1);
  const copied = page.url();

  // Deleting the meal would take its four planned meals with it, and says so.
  await page.goto('/meals');
  await page.getByRole('link', { name: new RegExp(MEAL) }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText("It's planned 4 times. Those planned meals go too.")).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();

  await page.goto(copied);
  await removeAll(page, 'Breakfast');
  await openDay(page, 1);
  await expect(planned(page, 'Breakfast')).toHaveCount(1);
  await removeAll(page, 'Breakfast');

  // Back to the first planned week to remove the originals.
  const second = page.url();
  await page.getByRole('link', { name: 'Previous week' }).click();
  await expect(page).not.toHaveURL(second);
  await removeAll(page, 'Breakfast');
  await openDay(page, 1);
  await removeAll(page, 'Breakfast');
  await expect(dayLinks(page).nth(0)).toHaveAccessibleName(/nothing planned$/);
  await expect(dayLinks(page).nth(1)).toHaveAccessibleName(/nothing planned$/);
});

test('shows portions for the household', async ({ page }) => {
  await setProfile(page);
  await ensureMeal(page);
  await page.goto('/settings');
  const household = page.getByRole('region', { name: 'Household' });
  await household.getByRole('button', { name: 'Add someone' }).click();
  await household.getByLabel('Name').fill('Sam');
  await household.getByLabel('Portion').fill('0.8');
  await household.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(household.getByText('Sam', { exact: true })).toBeVisible();

  await openNextWeek(page);
  await plan(page, 'Dinner', []);
  const row = planned(page, 'Dinner');
  await expect(row).toContainText('You, Sam · 1.8 portions');

  await row.getByRole('button', { name: new RegExp(MEAL) }).click();
  await row.getByRole('checkbox', { name: 'You' }).uncheck();
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('not eating');
  await expect(row).toContainText('Sam · 0.8 portions');

  await removeAll(page, 'Dinner');

  await page.goto('/settings');
  await household.getByRole('button', { name: 'Edit Sam' }).click();
  await household.getByRole('button', { name: 'Delete' }).click();
  await household.getByRole('button', { name: 'Remove for good' }).click();
  // The row is in edit mode until the removal is saved, so wait for it to go.
  await expect(household.getByRole('button', { name: 'Remove for good' })).toHaveCount(0);
  await expect(household.getByText('Sam', { exact: true })).toHaveCount(0);
});

test('confirms, skips and undoes a planned meal on a past day', async ({ page }) => {
  await setProfile(page);
  await ensureMeal(page);
  // Last week's days are all past, and Today's balance never sees them.
  await page.goto('/week');
  await page.getByRole('link', { name: 'Previous week' }).click();
  await expect(page).toHaveURL(/\/week\?start=/);
  await plan(page, 'Lunch', []);
  const row = planned(page, 'Lunch');
  const open = () => row.getByRole('button', { name: new RegExp(MEAL) }).click();
  const energy = (await row.getByText(/^[\d,]+ kcal$/).innerText()).trim();

  await open();
  // A refused portion log is shown, and is gone after a later Confirm and Undo.
  await row.getByText('Log a different portion', { exact: true }).click();
  await row.getByLabel('Portions').fill('0');
  await row.getByRole('button', { name: 'Log', exact: true }).click();
  await expect(row.getByRole('alert')).toHaveCount(1);
  await row.getByRole('button', { name: 'Confirm' }).click();
  await expect(row.getByText('Logged', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(row.getByRole('alert')).toHaveText('Undo the confirm first.');
  await row.getByRole('button', { name: 'Undo' }).click();
  await expect(row.getByText('Logged', { exact: true })).toHaveCount(0);
  await expect(row.getByRole('alert')).toHaveCount(0);

  // A refused change of eaters is shown, and is gone after a later Skip.
  await row.getByRole('checkbox', { name: 'You' }).uncheck();
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByRole('alert')).toHaveText('Choose at least one person.');
  await row.getByRole('button', { name: 'Skip' }).click();
  await expect(row.getByText('Skipped', { exact: true }).first()).toBeVisible();
  await expect(row.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Days' }).getByRole('link').nth(0)).toHaveAccessibleName(
    /nothing planned$/,
  );
  await row.getByRole('button', { name: 'Undo' }).click();
  await expect(row.getByText('Skipped', { exact: true })).toHaveCount(0);

  await row.getByText('Log a different portion', { exact: true }).click();
  await row.getByLabel('Portions').fill('2');
  await row.getByRole('button', { name: 'Log', exact: true }).click();
  await expect(row.getByText('Logged', { exact: true }).first()).toBeVisible();
  await expect(row.getByText(/^[\d,]+ kcal$/).first()).not.toHaveText(energy);
  await row.getByRole('button', { name: 'Undo' }).click();
  await expect(row.getByText(energy, { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(row).toHaveCount(0);
});

test('stops at the window edge', async ({ page }) => {
  await setProfile(page);
  await page.goto('/week');
  for (let i = 0; i < 8; i++) {
    const start = page.url();
    await page.getByRole('link', { name: 'Next week' }).click();
    await expect(page).not.toHaveURL(start);
  }
  await expect(page.getByRole('link', { name: 'Next week' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Previous week' })).toBeVisible();

  // A week past the edge is not shown; the address falls back to this week.
  const edge = new URL(page.url()).searchParams.get('start') as string;
  const [y, m, d] = edge.split('-').map(Number);
  const beyond = new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
  await page.goto(`/week?start=${beyond}`);
  await expect(page).toHaveURL(/\/week$/);
});

test('disables planning while offline', async ({ page, context }) => {
  await setProfile(page);
  await ensureMeal(page);
  await openNextWeek(page);
  const add = slot(page, 'Breakfast').getByRole('button', { name: 'Add to Breakfast' });
  await expect(add).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toHaveCount(1);
  await expect(add).toBeDisabled();
  await context.setOffline(false);
  await expect(add).toBeEnabled();
  await expect(page.getByText("You're offline. This needs a connection.")).toHaveCount(0);
});
