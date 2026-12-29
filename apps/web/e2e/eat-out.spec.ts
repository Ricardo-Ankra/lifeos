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
  const remove = page.getByRole('button', { name: `Delete ${name}` });
  await remove.click();
  // The Edit button goes as soon as the panel opens, so wait for the row itself to go: a test
  // that ends before the delete is saved cuts it off and leaves the entry for later specs.
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(`^Edit ${name}`) })).toHaveCount(0);
}

/** Every visible control in `scope` is a full tap target on a 360 px phone. */
async function expectTapTargets(scope: Locator) {
  const controls = scope.locator('button, a, select, summary, textarea, input:not([type="hidden"])').filter({ visible: true });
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
  await expect(page.getByRole('link', { name: 'Restaurants', exact: true })).toHaveAttribute('aria-current', 'page');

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
  // The e2e profile's goal intake is below its minimum, so the minimum is named under the room.
  await expect(page.getByText(/^Your minimum is [\d,]+ kcal\.$/)).toBeVisible();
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

/** The day after a 'YYYY-MM-DD' day. */
function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

test('a changed plan stays said when the log day turns over', async ({ page, context }) => {
  await planTodaysDinner(page);
  await find(page, 'steers');
  await chooseDinner(page);
  const replaces = page.getByRole('checkbox', { name: `Replaces ${PLANNED_MEAL}` });
  await expect(replaces).toBeChecked();

  // The planned dinner goes in another tab, so logging in its place is refused.
  const other = await context.newPage();
  await removeTodaysDinner(other);
  await other.close();

  // The page data read after the refusal comes from the next log day, as it would just after
  // the day turns over. The server clock cannot be moved, so the day in that data is.
  let rewrite: () => void = () => {};
  const rewritten = new Promise<void>((resolve) => (rewrite = resolve));
  await page.route(
    (url) => url.pathname === '/eat-out',
    async (route) => {
      const headers = route.request().headers();
      if (route.request().method() !== 'GET' || headers['rsc'] !== '1' || headers['next-router-prefetch']) {
        await route.fallback();
        return;
      }
      const response = await route.fetch();
      const body = await response.text();
      const today = /"day":"(\d{4}-\d{2}-\d{2})"/.exec(body)?.[1];
      const served = { ...response.headers() };
      delete served['content-encoding'];
      delete served['content-length'];
      if (!today) {
        await route.fulfill({ response, headers: served, body });
        return;
      }
      const tomorrow = nextDay(today);
      await route.fulfill({
        response,
        headers: served,
        body: body.replaceAll(`"day":"${today}"`, `"day":"${tomorrow}"`).replaceAll(`:${today}"`, `:${tomorrow}"`),
      });
      rewrite();
    },
  );

  await picks(page).nth(0).getByRole('button', { name: 'Log it' }).click();
  await rewritten;
  // The new data is on screen: the planned dinner has gone, and the sentence is still in view.
  await expect(replaces).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Your plan changed. Check it and try again.');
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

// More, the rest of the menu and checking typed dishes. These run in this order: the correction
// in the second test stays in the database, so the first test must see the menu's own figure.

/** A dish card in the picks or in the rest of the menu (not a checked row). */
const menuCard = (page: Page, name: string) =>
  page
    .locator('[aria-label="Dishes to order"] > li, [aria-label="Rest of the menu"] > li')
    .filter({ has: page.getByRole('heading', { name, exact: true }) });
const rest = (page: Page) => page.getByRole('list', { name: 'Rest of the menu' }).locator(':scope > li');
const restCard = (page: Page, name: string) =>
  rest(page).filter({ has: page.getByRole('heading', { name, exact: true }) });
const checkRows = (page: Page) => page.getByRole('list', { name: 'Checked dishes' }).locator(':scope > li');
const checkRow = (page: Page, name: string) =>
  checkRows(page).filter({ has: page.getByRole('heading', { name, exact: true }) });

async function openRest(page: Page) {
  await page.locator('summary', { hasText: 'See the rest of the menu' }).click();
  await expect(rest(page).first()).toBeVisible();
}

async function openMore(card: Locator) {
  await card.locator('summary', { hasText: 'More' }).click();
}

async function checkDishes(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Up to five dishes, separated by commas' }).fill(text);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
}

/** Saves the owner's figure from a card's More, opening it when it is closed. */
async function correct(card: Locator, kcal: string) {
  if (!(await card.getByLabel('Energy (kcal)').isVisible())) await openMore(card);
  await card.getByLabel('Energy (kcal)').fill(kcal);
  await expect(card.getByText('Leave protein, carbs, fat and fibre blank to scale them.')).toBeVisible();
  await card.getByRole('button', { name: 'Save figure' }).click();
}

test('says why a menu figure was turned down', async ({ page }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  await openRest(page);
  const burger = menuCard(page, 'Burger & Chips');
  await openMore(burger);
  await expect(burger.getByText('The menu lists 299 kcal, which looks wrong for this dish.')).toBeVisible();
  await expect(burger.getByText('Steers. Estimated.')).toBeVisible();
  await expect(burger.getByRole('link', { name: 'menucalories.co.za' })).toBeVisible();
  // The figure form starts on the figure in use, with the macros blank.
  await expect(burger.getByLabel('Energy (kcal)')).toHaveValue('900');
  await expect(burger.getByLabel('Protein (g)')).toHaveValue('');

  // The open panels fit a small phone too.
  await openMore(pick(page, 'Flame-grilled chicken'));
  await expect(pick(page, 'Flame-grilled chicken').getByRole('button', { name: 'Not for me' })).toBeVisible();
  // Not for me is for picks only.
  await expect(burger.getByRole('button', { name: 'Not for me' })).toHaveCount(0);
  await expectTapTargets(page.getByRole('main'));
  await expectNoSidewaysScroll(page);
});

test('a corrected figure shows in both halves', async ({ page }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  await checkDishes(page, 'burger & chips');
  const row = checkRow(page, 'Burger & Chips');
  await expect(row).toContainText('900 kcal');

  await correct(row, '820');
  await expect(row).toContainText('820 kcal');
  await expect(row.getByRole('status')).toHaveText('Saved.');
  await expect(row).toContainText('Lighter: skip the chips, about 440 kcal');
  await openRest(page);
  await expect(menuCard(page, 'Burger & Chips')).toContainText('820 kcal');

  // Typing again clears the note.
  await row.getByLabel('Protein (g)').fill('5');
  await expect(row.getByRole('status')).toHaveText('');

  // A figure out of range is refused in the form, against the energy field.
  await correct(row, '9000');
  await expect(row.getByRole('alert')).toHaveText('Enter calories from 1 to 4,000 kcal.');
  await expect(row.getByRole('status')).toHaveText('');
  await expect(row.getByLabel('Energy (kcal)')).toHaveAttribute('aria-invalid', 'true');
  await expect(row.getByLabel('Protein (g)')).not.toHaveAttribute('aria-invalid');
  await expect(row).toContainText('820 kcal');

  // Saving the same energy with new protein says so too, and the form starts again.
  await row.getByLabel('Protein (g)').fill('40');
  await correct(row, '820');
  await expect(row).toContainText('820 kcal · 40 g protein');
  await expect(row.getByRole('status')).toHaveText('Saved.');
  await expect(row.getByLabel('Protein (g)')).toHaveValue('');

  // A new check starts its rows afresh: the note does not move to the dish now in this place.
  await checkDishes(page, 'ribs');
  const ribs = checkRow(page, 'Ribs 400 g');
  await expect(ribs).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'Checked dishes' }).getByText('Saved.')).toHaveCount(0);
  await openMore(ribs);
  await expect(ribs.getByRole('status')).toHaveText('');
  await expect(ribs.getByLabel('Energy (kcal)')).toHaveValue('1200');
});

test('checks typed dishes side by side', async ({ page }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  // Reading the menu again clears dishes checked against the old one, and keeps what was typed.
  await checkDishes(page, 'ribs');
  await expect(checkRows(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(checkRows(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Up to five dishes, separated by commas' })).toHaveValue('ribs');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();

  await checkDishes(page, 'king burger and chips, ribs');
  await expect(checkRows(page)).toHaveCount(2);
  const king = checkRow(page, 'King burger');
  const ribs = checkRow(page, 'Ribs 400 g');
  await expect(king).toContainText('1,150 kcal');
  await expect(ribs).toContainText('1,200 kcal');
  await expect(king.getByText('Lighter: skip the chips, about 770 kcal')).toBeVisible();
  await expect(ribs.getByText(/^Lighter:/)).toHaveCount(0);
  await expectTapTargets(page.getByRole('main'));
  await expectNoSidewaysScroll(page);

  await king.getByRole('button', { name: 'Log this instead' }).click();
  await expect(page).toHaveURL(/\/today$/);
  const entry = page.getByRole('listitem').filter({ hasText: 'King burger, skip the chips' });
  await expect(entry.getByRole('button', { name: /^Edit King burger, skip the chips, 770 kcal$/ })).toBeVisible();
  await expect(entry).toContainText('Steers. Estimated.');

  await deleteEntry(page, 'King burger, skip the chips');
});

test('not for me brings in the next dish', async ({ page }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  await expect(picks(page)).toHaveCount(3);
  const before = await picks(page).getByRole('heading').allInnerTexts();
  const name = before[0];

  const first = pick(page, name);
  await openMore(first);
  await first.getByRole('button', { name: 'Not for me' }).click();
  await expect(pick(page, name)).toHaveCount(0);
  await expect(picks(page)).toHaveCount(3);
  const after = await picks(page).getByRole('heading').allInnerTexts();
  expect(after.filter((n) => !before.includes(n))).toHaveLength(1);

  // Hidden dishes come last in the rest of the menu, with a way back.
  await openRest(page);
  await expect(rest(page).last().getByRole('heading')).toHaveText(name);
  await expect(restCard(page, name).getByRole('button', { name: 'Bring back' })).toBeVisible();
  await expectTapTargets(page.getByRole('main'));
  await restCard(page, name).getByRole('button', { name: 'Bring back' }).click();
  await expect(pick(page, name)).toBeVisible();
  await expect(restCard(page, name)).toHaveCount(0);
  await expect(picks(page).getByRole('heading')).toHaveText(before);
});

test('checks without a menu', async ({ page }) => {
  await page.goto('/eat-out');
  await field(page).fill('nomenu cafe');
  await findButton(page).click();
  await expect(page).toHaveURL(/\/eat-out\?name=nomenu(\+|%20)cafe$/);
  await chooseDinner(page);
  await checkDishes(page, 'prawn curry');
  const curry = checkRow(page, 'prawn curry');
  await expect(curry).toContainText('800 kcal');

  await curry.getByRole('button', { name: 'Log it' }).click();
  await expect(page).toHaveURL(/\/today$/);
  const entry = page.getByRole('listitem').filter({ hasText: 'prawn curry' });
  await expect(entry.getByRole('button', { name: /^Edit prawn curry, 800 kcal$/ })).toBeVisible();
  await expect(entry).toContainText('nomenu cafe. Estimated.');

  // The restaurant is saved with the dish, and no menu.
  await find(page, 'nomenu cafe');
  await expect(page.getByRole('heading', { name: 'nomenu cafe', level: 2 })).toBeVisible();
  await expect(page.getByText('No menu found yet', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Look again' })).toBeVisible();
  await chooseDinner(page);
  await expect(pick(page, 'prawn curry')).toContainText('800 kcal');

  await deleteEntry(page, 'prawn curry');
});

test('a correction where no menu was found saves the restaurant and keeps the check', async ({ page }) => {
  await page.goto(`/eat-out?${new URLSearchParams({ name: 'Corner Bistro' })}`);
  await chooseDinner(page);
  await checkDishes(page, 'fish cake, lamb stew');
  await expect(checkRows(page)).toHaveCount(2);
  const fish = checkRow(page, 'fish cake');
  await expect(fish).toContainText('800 kcal');

  await correct(fish, '500');
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);
  // The check stays: the restaurant is the same one, now saved.
  await expect(checkRows(page)).toHaveCount(2);
  await expect(fish).toContainText('500 kcal');
  await expect(checkRow(page, 'lamb stew')).toContainText('800 kcal');
  await expect(page.getByText('No menu found yet', { exact: true })).toBeVisible();
  await expect(menuCard(page, 'fish cake')).toContainText('500 kcal');
});

test('source links are plain web addresses', async ({ page }) => {
  await find(page, 'steers');
  await chooseDinner(page);
  await openRest(page);
  const links = page.getByRole('main').locator('a[target="_blank"]');
  expect(await links.count()).toBeGreaterThan(0);
  for (const link of await links.all()) {
    expect(await link.getAttribute('href')).toMatch(/^https?:\/\//);
    expect(await link.getAttribute('rel')).toBe('noopener noreferrer');
  }
});
