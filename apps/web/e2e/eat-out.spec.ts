import { expect, test, type Locator, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

// The fake restaurant AI (LIFEOS_FAKE_AI=1) serves Steers for any text holding "steers", and
// Moonlight Grill for anything else. Text holding "nomenu" finds nothing and text holding "busy"
// answers as the free AI at its limit, so other names here must not hold those words.
// Each test chooses Dinner first, so the time of day does not change what is picked.
// The tests run in order and share the database; each removes what it logs.

const FIELD = 'Restaurant, and area if it helps';
const PLANNED_MEAL = 'Seeded test oats';

const field = (page: Page) => page.getByLabel(FIELD);
const findButton = (page: Page) => page.getByRole('button', { name: 'Find', exact: true });
const picks = (page: Page) => page.getByRole('list', { name: 'Dishes to order' }).locator(':scope > li');
const pick = (page: Page, name: string) =>
  picks(page).filter({ has: page.getByRole('heading', { name, exact: true }) });

async function chooseDinner(page: Page) {
  await page.getByRole('combobox', { name: 'Meal' }).selectOption('dinner');
}

/** Finds a restaurant from the Eating out page, which opens its saved menu. */
async function find(page: Page, name: string) {
  await page.goto('/eat-out');
  await field(page).fill(name);
  await findButton(page).click();
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);
}

/** Deletes a logged entry from Today, by the start of its name. */
async function deleteEntry(page: Page, name: string) {
  await page.goto('/today');
  await page.getByRole('button', { name: new RegExp(`^Edit ${name}`) }).click();
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^Edit ${name}`) })).toHaveCount(0);
}

/** Every visible control in `scope` is a full tap target on a 360 px phone. */
async function expectTapTargets(scope: Locator) {
  const controls = scope.locator('button, a, select, summary, input:not([type="hidden"])').filter({ visible: true });
  expect(await controls.count()).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    const label = (await control.getAttribute('aria-label')) ?? (await control.innerText().catch(() => ''));
    expect(box?.width, `width of ${label}`).toBeGreaterThanOrEqual(44);
    expect(box?.height, `height of ${label}`).toBeGreaterThanOrEqual(44);
  }
}

async function expectNoSidewaysScroll(page: Page) {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: 'e2e/.auth/owner.json' });
  await setProfile(page);
  await page.close();
});

test('opens from Today and suggests three dishes', async ({ page }) => {
  await page.goto('/today');
  await page.getByRole('link', { name: 'Eating out' }).click();
  await expect(page).toHaveURL(/\/eat-out$/);
  await expect(page.getByRole('heading', { name: 'Eating out', level: 1 })).toBeVisible();

  await field(page).fill('steers');
  await findButton(page).click();
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);
  await chooseDinner(page);

  await expect(page.getByRole('heading', { name: 'Steers', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Order one of these' })).toBeVisible();
  await expect(picks(page)).toHaveCount(3);
  await expect(picks(page).nth(0).getByRole('heading')).toHaveText('Grilled chicken salad');
  await expect(picks(page).nth(1).getByRole('heading')).toHaveText('Flame-grilled chicken');
  await expect(page.getByText(/^About [\d,]+ kcal for dinner$/)).toBeVisible();
  // Each pick says what it leaves of today.
  await expect(pick(page, 'Flame-grilled chicken').getByText(/^[\d,]+ left today after this$/)).toBeVisible();
});

test('a repeat visit opens from Recent', async ({ page }) => {
  await page.goto('/eat-out');
  const recent = page.getByRole('region', { name: 'Recent' });
  if ((await recent.getByRole('link', { name: 'Steers' }).count()) === 0) await find(page, 'steers');

  await page.goto('/eat-out');
  await recent.getByRole('link', { name: 'Steers' }).click();
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);
  await chooseDinner(page);
  await expect(page.getByRole('heading', { name: 'Steers', level: 2 })).toBeVisible();
  await expect(page.getByText(/^menu saved \d{1,2} [A-Z][a-z]{2}$/)).toBeVisible();
  await expect(picks(page)).toHaveCount(3);
});

test('logs a dish and returns to Today', async ({ page }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  const chicken = pick(page, 'Flame-grilled chicken');
  await expect(chicken).toContainText('520 kcal');
  await expect(chicken).toContainText('side salad');
  await expect(chicken.getByText('estimate', { exact: true })).toBeVisible();

  await chicken.getByRole('button', { name: 'Log it' }).click();
  await expect(page).toHaveURL(/\/today$/);
  const entry = page.getByRole('listitem').filter({ hasText: 'Flame-grilled chicken' });
  await expect(entry.getByRole('button', { name: /^Edit Flame-grilled chicken, 520 kcal$/ })).toBeVisible();
  await expect(entry.getByText('estimate', { exact: true })).toBeVisible();
  await expect(entry).toContainText('Steers. Figure from menucalories.co.za.');

  await deleteEntry(page, 'Flame-grilled chicken');
});

test('asks before using another restaurant', async ({ page }) => {
  await page.goto('/eat-out');
  await field(page).fill('Zanzibar Grill');
  await findButton(page).click();
  const question = page.getByText('Did you mean Moonlight Grill?');
  await expect(question).toBeVisible();
  await expectTapTargets(page.getByRole('main'));

  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(field(page)).toHaveValue('Zanzibar Grill');
  await expect(field(page)).toBeFocused();

  await findButton(page).click();
  await expect(question).toBeVisible();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);
  await chooseDinner(page);
  await expect(page.getByRole('heading', { name: 'Moonlight Grill', level: 2 })).toBeVisible();
  await expect(pick(page, 'Grilled hake')).toBeVisible();
});

test('no menu and a busy AI say so', async ({ page }) => {
  await page.goto('/eat-out');
  await field(page).fill('nomenu cafe');
  await findButton(page).click();
  await expect(page).toHaveURL(/\/eat-out\?name=nomenu(\+|%20)cafe$/);
  await chooseDinner(page);
  await expect(page.getByText("Couldn't find a menu for nomenu cafe. Check the name or add the area.")).toBeVisible();
  await expect(picks(page)).toHaveCount(0);

  await field(page).fill('busy bistro');
  await findButton(page).click();
  await expect(page.getByRole('form', { name: 'Find a restaurant' }).getByRole('alert')).toHaveText('The free AI is at its limit. Try again in a minute.');
  await expect(field(page)).toHaveValue('busy bistro');
});

test('says when a dish has gone from the menu, and logs nothing', async ({ page, context }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  const first = picks(page).nth(0);
  const name = await first.getByRole('heading').innerText();

  // Reading the menu again in another tab replaces every dish the owner has not touched,
  // so the dish this page shows is no longer on the menu.
  const other = await context.newPage();
  await other.goto(page.url());
  const refreshed = other.waitForResponse((r) => r.request().method() === 'POST');
  await other.getByRole('button', { name: 'Refresh' }).click();
  await refreshed;
  await other.close();

  await first.getByRole('button', { name: 'Log it' }).click();
  const gone = 'That dish is no longer on this menu. Pick it again.';
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(gone);
  // The page data is read again: the old card is replaced and the sentence stays in view above the picks.
  await expect(page.getByRole('list', { name: 'Dishes to order' }).getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(gone);
  await expect(picks(page)).toHaveCount(3);
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);

  await page.goto('/today');
  await expect(page.getByRole('button', { name: new RegExp(`^Edit ${name}`) })).toHaveCount(0);
});

/** Plans the seeded meal for today's dinner through the Week tab, as week.spec.ts does. */
async function planTodaysDinner(page: Page) {
  await page.goto('/week');
  const dinner = page.getByRole('region', { name: 'Dinner' });
  await dinner.getByRole('button', { name: 'Add to Dinner' }).click();
  const form = page.getByRole('form', { name: 'Add to Dinner' });
  const meal = form.getByRole('combobox', { name: 'Meal', exact: true });
  const value = await meal.evaluate(
    (select: HTMLSelectElement, name) => [...select.options].find((o) => o.text.startsWith(name))?.value ?? '',
    PLANNED_MEAL,
  );
  await meal.selectOption(value);
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(dinner.getByRole('listitem').filter({ hasText: PLANNED_MEAL })).toHaveCount(1);
}

async function removeTodaysDinner(page: Page) {
  await page.goto('/week');
  const rows = page.getByRole('region', { name: 'Dinner' }).getByRole('listitem').filter({ hasText: PLANNED_MEAL });
  while ((await rows.count()) > 0) {
    const before = await rows.count();
    await rows.first().getByRole('button', { name: new RegExp(PLANNED_MEAL) }).click();
    await rows.first().getByRole('button', { name: 'Remove' }).click();
    await expect(rows).toHaveCount(before - 1);
  }
}

test("replaces tonight's planned meal", async ({ page }) => {
  await planTodaysDinner(page);

  await find(page, 'steers');
  await chooseDinner(page);
  const replaces = page.getByRole('checkbox', { name: `Replaces ${PLANNED_MEAL}` });
  await expect(replaces).toBeChecked();
  await expectTapTargets(page.getByRole('main'));
  await replaces.uncheck();
  // Changing the meal ticks it again.
  await page.getByRole('combobox', { name: 'Meal' }).selectOption('lunch');
  await expect(replaces).toHaveCount(0);
  await chooseDinner(page);
  await expect(replaces).toBeChecked();

  const first = picks(page).nth(0);
  const name = await first.getByRole('heading').innerText();
  await first.getByRole('button', { name: 'Log it' }).click();
  await expect(page).toHaveURL(/\/today$/);
  const planned = page.getByRole('group', { name: 'Dinner' }).getByRole('listitem').filter({ hasText: PLANNED_MEAL });
  await expect(planned.getByText('Skipped', { exact: true })).toBeVisible();

  await deleteEntry(page, name);
  await removeTodaysDinner(page);
});

test('every control is a full tap target and nothing scrolls sideways', async ({ page }) => {
  await page.goto('/eat-out');
  await expectTapTargets(page.getByRole('main'));
  await expectNoSidewaysScroll(page);

  await find(page, 'steers');
  await chooseDinner(page);
  await expect(picks(page)).toHaveCount(3);
  await expectTapTargets(page.getByRole('main'));
  await expectNoSidewaysScroll(page);

  await page.goto('/today');
  const eatingOut = page.getByRole('link', { name: 'Eating out' });
  const box = await eatingOut.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await expectNoSidewaysScroll(page);
});
