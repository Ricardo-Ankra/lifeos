import { expect, test, type Locator, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

/** A line's text with its whitespace tidied, as `toHaveText` compares it. */
const textOf = async (l: Locator) => ((await l.textContent()) ?? '').replace(/\s+/g, ' ').trim();

/** The first figure in a line, such as 550 in "550 kcal deficit today". */
const figureOf = (text: string) => Number(text.match(/[\d,]+/)?.[0].replace(/,/g, ''));

test('logs food and a workout, edits and deletes the food, and the balance follows', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await expect(page.getByText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) \d{1,2} [A-Z][a-z]{2}$/)).toBeVisible();

  const eaten = page.locator('dt:has-text("Eaten") + dd');
  const burnt = page.locator('dt:has-text("Burnt") + dd');
  const balance = page.getByRole('region', { name: 'Balance' });
  const headline = balance.getByText(/^[\d,]+ kcal deficit today$/);
  const room = balance.getByText(/^[\d,]+ kcal left to eat and stay on target$/);
  await expect(eaten).toHaveText('0 kcal');
  // With nothing eaten the day counts at its goal intake, so it is on target with the whole goal left.
  await expect(headline).toBeVisible();
  await expect(balance.getByText(/^Target [\d,]+ · on target$/)).toBeVisible();
  await expect(room).toBeVisible();
  const headlineEmpty = await textOf(headline);
  const roomEmpty = await textOf(room);

  // Add food opens in place; the manual kcal form is folded under "Enter kcal yourself".
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Oats');
  await addFood.getByLabel('Energy (kcal)').fill('350');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await expect(eaten).toHaveText('350 kcal');
  await expect(page.getByRole('listitem').filter({ hasText: 'Oats' })).toBeVisible();
  await expect(addFood.getByLabel('Name')).toHaveValue('');
  // Food comes out of the room left to eat; the deficit already counts the goal intake.
  await expect(room).not.toHaveText(roomEmpty);
  await expect(headline).toHaveText(headlineEmpty);

  const burntBefore = await burnt.innerText();
  const headlineBefore = await textOf(headline);
  const roomBefore = await textOf(room);
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  const addWorkout = page.getByRole('form', { name: 'Add workout' });
  await addWorkout.getByLabel('Name').fill('Run');
  await addWorkout.getByLabel('Burnt (kcal)').fill('500');
  await addWorkout.getByLabel('Minutes').fill('45');
  await addWorkout.getByRole('button', { name: 'Add workout' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Run' })).toBeVisible();
  await expect(burnt).toHaveText(/^[\d,]+ kcal so far, and expecting [\d,]+ kcal for today$/);
  await expect(burnt).not.toHaveText(burntBefore);
  // A workout raises today's deficit and never changes the room left to eat.
  await expect.poll(async () => figureOf(await textOf(headline))).toBeGreaterThan(figureOf(headlineBefore));
  await expect(room).toHaveText(roomBefore);

  await page.getByRole('button', { name: 'Edit Oats' }).click();
  const edit = page.getByRole('form', { name: 'Edit Oats' });
  await expect(edit.getByLabel('Energy (kcal)')).toHaveValue('350');
  await edit.getByLabel('Energy (kcal)').fill('400');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(eaten).toHaveText('400 kcal');

  // Delete sits inside the row's edit panel.
  await page.getByRole('button', { name: 'Edit Oats' }).click();
  await page.getByRole('button', { name: 'Delete Oats' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Oats' })).toHaveCount(0);
  await expect(eaten).toHaveText('0 kcal');
});

test('estimates a workout from its activity, and again when the minutes change', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  const add = page.getByRole('form', { name: 'Add workout' });
  await add.getByLabel('Minutes').fill('60');
  await add.getByRole('button', { name: 'Add workout' }).click();
  await expect(add.getByText('Enter the energy, or choose an activity to estimate it.')).toBeVisible();

  await add.getByRole('combobox', { name: 'Activity' }).selectOption('Squash');
  await add.getByRole('button', { name: 'Add workout' }).click();
  const entry = page.getByRole('listitem').filter({ hasText: 'Squash' });
  await expect(entry.getByText('estimate', { exact: true })).toBeVisible();
  await expect(add.getByRole('combobox', { name: 'Activity' })).toHaveValue('');

  const kcalOf = async () => Number((await entry.getByRole('button').getAttribute('aria-label'))?.match(/([\d,]+) kcal/)?.[1].replace(',', ''));
  const hour = await kcalOf();
  expect(hour).toBeGreaterThan(0);
  await entry.getByRole('button').click();
  const edit = page.getByRole('form', { name: 'Edit Squash' });
  await expect(edit.getByRole('combobox', { name: 'Activity' })).toHaveValue('squash');
  await expect(edit.getByLabel('Burnt (kcal)')).toHaveValue('');
  await expect(edit.getByLabel('Burnt (kcal)')).toHaveAttribute('placeholder', `about ${hour}`);
  await edit.getByLabel('Minutes').fill('30');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toHaveCount(0);
  // Both figures are rounded to 10 kcal, so half is within 5.
  await expect.poll(async () => Math.abs((await kcalOf()) - hour / 2)).toBeLessThanOrEqual(5);

  await page.getByRole('button', { name: /^Edit Squash/ }).click();
  await page.getByRole('button', { name: 'Delete Squash' }).click();
  await expect(entry).toHaveCount(0);
});

test('shows the problem under the field and keeps what was typed', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Mystery');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await expect(addFood.getByRole('alert')).toContainText('Enter an amount above 0');
  await expect(addFood.getByLabel('Name')).toHaveValue('Mystery');
});

test('logs typed food', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');

  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const typed = page.getByRole('form', { name: 'What did you eat?' });
  await expect(typed.getByLabel('What did you eat?')).toBeFocused();
  await typed.getByLabel('What did you eat?').fill('2 egg, 50 g bread');
  await typed.getByRole('button', { name: 'Work it out' }).click();

  const lines = page.getByRole('list', { name: 'Ingredients' });
  await expect(lines.locator('> li')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Nutrition' })).toContainText('269 kcal');
  await page.getByRole('button', { name: 'Log it' }).click();

  await expect(eaten).toHaveText('269 kcal');
  const entry = page.getByRole('listitem').filter({ hasText: '2 egg, 50 g bread' });
  await expect(entry).toBeVisible();
  await expect(typed.getByLabel('What did you eat?')).toHaveValue('');

  await page.getByRole('button', { name: /^Edit 2 egg, 50 g bread/ }).click();
  await page.getByRole('button', { name: 'Delete 2 egg, 50 g bread' }).click();
  await expect(eaten).toHaveText('0 kcal');
});

test('changes the amount of one food in a typed entry, and takes one out', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const typed = page.getByRole('form', { name: 'What did you eat?' });
  await typed.getByLabel('What did you eat?').fill('2 egg, 50 g bread');
  await typed.getByRole('button', { name: 'Work it out' }).click();
  await page.getByRole('button', { name: 'Log it' }).click();
  await expect(eaten).toHaveText('269 kcal');

  await page.getByRole('button', { name: /^Edit 2 egg, 50 g bread/ }).click();
  const edit = page.getByRole('form', { name: 'Edit 2 egg, 50 g bread' });
  await expect(edit.getByLabel('Grams of egg')).toHaveValue('100');
  await expect(edit.getByLabel('Grams of bread')).toHaveValue('50');
  // A decimal comma, as an iPhone set to South Africa types it.
  await edit.getByLabel('Grams of bread').fill('100,0');
  await expect(edit.getByText('Total 395 kcal')).toBeVisible();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(eaten).toHaveText('395 kcal');

  await page.getByRole('button', { name: /^Edit 2 egg, 50 g bread/ }).click();
  await expect(edit.getByLabel('Grams of bread')).toHaveValue('100');
  await edit.getByRole('button', { name: 'Remove egg' }).click();
  await expect(edit.getByText('Total 252 kcal')).toBeVisible();
  // The last food cannot be taken out: deleting the entry does that.
  await expect(edit.getByRole('button', { name: 'Remove bread' })).toBeHidden();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(eaten).toHaveText('252 kcal');

  await page.getByRole('button', { name: /^Edit 2 egg, 50 g bread/ }).click();
  await page.getByRole('button', { name: 'Delete 2 egg, 50 g bread' }).click();
  await expect(eaten).toHaveText('0 kcal');
});

test('guesses an amount that was not typed, and says so', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const typed = page.getByRole('form', { name: 'What did you eat?' });
  await typed.getByLabel('What did you eat?').fill('bread');
  await typed.getByRole('button', { name: 'Work it out' }).click();

  const lines = page.getByRole('list', { name: 'Ingredients' });
  await expect(lines.getByText('about 100 g', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nutrition' })).toContainText('252 kcal');
  await page.getByRole('button', { name: 'Log it' }).click();

  const entry = page.getByRole('listitem').filter({ hasText: 'bread' });
  await expect(entry.getByText('estimate', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Edit bread/ }).click();
  await page.getByRole('button', { name: 'Delete bread' }).click();
  await expect(page.locator('dt:has-text("Eaten") + dd')).toHaveText('0 kcal');
});

/** Builds a one-portion meal through the Meals form. */
async function buildMeal(page: Page, name: string, text: string) {
  await page.goto('/meals/new');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Makes').fill('1');
  await page.getByLabel('Ingredients').fill(text);
  await page.getByRole('button', { name: 'Work it out' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);
}

test('logs a saved meal, which then comes first in the list', async ({ page }) => {
  await setProfile(page);
  await buildMeal(page, 'Chicken wrap', '200 g chicken breast, 50 g tortilla wrap');
  await buildMeal(page, 'Egg on toast', '2 egg, 50 g bread');

  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Log a saved meal', { exact: true }).click();
  const saved = page.getByRole('form', { name: 'Log a saved meal' });
  const meal = saved.getByRole('combobox');
  // Nothing logged yet: the newest edited comes first and is chosen, with its energy per portion.
  await expect(meal.locator('option').first()).toHaveText('Egg on toast (269 kcal)');
  await expect(meal.locator('option:checked')).toHaveText('Egg on toast (269 kcal)');

  await meal.selectOption({ label: 'Chicken wrap (337 kcal)' });
  // Exact: the meal list's label holds every option's text, which can run into "portionS".
  await saved.getByLabel('Portions', { exact: true }).fill('1.5');
  await saved.getByRole('button', { name: 'Log meal' }).click();

  await expect(eaten).toHaveText('506 kcal');
  const entry = page.getByRole('listitem').filter({ hasText: 'Chicken wrap, 1.5 portions' });
  await expect(entry).toBeVisible();
  await expect(entry.getByText('estimate', { exact: true })).toBeVisible();
  // Logging it moves it to the top, chosen for next time.
  await expect(meal.locator('option').first()).toHaveText('Chicken wrap (337 kcal)');
  await expect(meal.locator('option:checked')).toHaveText('Chicken wrap (337 kcal)');

  await page.getByRole('button', { name: /^Edit Chicken wrap, 1.5 portions/ }).click();
  await page.getByRole('button', { name: 'Delete Chicken wrap, 1.5 portions' }).click();
  await expect(eaten).toHaveText('0 kcal');
});

test('filters saved meals by name once there are more than 8', async ({ page }) => {
  await setProfile(page);
  for (let i = 1; i <= 9; i++) await buildMeal(page, `Batch meal ${i}`, '100 g basmati rice');

  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Log a saved meal', { exact: true }).click();
  const saved = page.getByRole('form', { name: 'Log a saved meal' });
  const find = saved.getByRole('searchbox', { name: 'Find a meal' });
  await find.fill('batch meal 7');
  const options = saved.getByRole('combobox').locator('option');
  await expect(options).toHaveCount(1);
  await expect(saved.getByRole('combobox').locator('option:checked')).toHaveText(/^Batch meal 7 \(/);
  await find.fill('nothing called this');
  await expect(options).toHaveCount(0);
  await expect(saved.getByText('No meal matches “nothing called this”.')).toBeVisible();
  await find.fill('');
  await expect(options).not.toHaveCount(0);
});

/** Removes every copy of a meal from today's Snacks on the Week tab. */
async function removePlannedSnacks(page: Page, meal: string) {
  await page.goto('/week');
  const rows = page.getByRole('region', { name: 'Snacks' }).getByRole('listitem').filter({ hasText: meal });
  while ((await rows.count()) > 0) {
    const before = await rows.count();
    await rows.first().getByRole('button', { name: new RegExp(meal) }).click();
    await rows.first().getByRole('button', { name: 'Remove' }).click();
    await expect(rows).toHaveCount(before - 1);
  }
}

test('confirms a planned meal in one tap', async ({ page }) => {
  await setProfile(page);
  const MEAL = 'Today test toast';
  await buildMeal(page, MEAL, '50 g bread');
  await removePlannedSnacks(page, MEAL);

  // Snacks has no slot time, so by day the forecast does not count it before it is confirmed.
  // Between 00:00 and 04:00 the log day is still yesterday, so every planned slot counts at once.
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', hour: '2-digit', hourCycle: 'h23' }).format(new Date()),
  );
  const dayIsOver = hour < 4;
  await page.goto('/week');
  const snacks = page.getByRole('region', { name: 'Snacks' });
  await snacks.getByRole('button', { name: 'Add to Snacks' }).click();
  const form = page.getByRole('form', { name: 'Add to Snacks' });
  const picker = form.getByRole('combobox', { name: 'Meal', exact: true });
  const value = await picker.evaluate(
    (select: HTMLSelectElement, name) => [...select.options].find((o) => o.text.startsWith(name))?.value ?? '',
    MEAL,
  );
  await picker.selectOption(value);
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);

  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  const beforeConfirm = () => (dayIsOver ? energy : '0 kcal');
  const planned = page.getByRole('region', { name: 'Planned' });
  const row = planned.getByRole('listitem').filter({ hasText: MEAL });
  await expect(row).toBeVisible();
  const energy = (await row.getByText(/^[\d,]+ kcal$/).innerText()).trim();
  await expect(eaten).toHaveText(beforeConfirm());
  if (dayIsOver) {
    await expect(page.getByText('Includes snacks, planned and not yet confirmed.')).toBeVisible();
    await expect(page.getByText(/^Planned later:/)).toHaveCount(0);
  } else {
    await expect(page.getByText(`Planned later: ${energy}, already taken off what’s left.`, { exact: true })).toBeVisible();
  }

  await row.getByRole('button', { name: 'Confirm' }).click();
  await expect(row.getByText('Logged', { exact: true })).toBeVisible();
  await expect(eaten).toHaveText(energy);
  await expect(page.getByRole('region', { name: 'Today’s entries' }).getByText(MEAL)).toBeVisible();
  await expect(page.getByText(/^Planned later:/)).toHaveCount(0);

  await row.getByRole('button', { name: 'Undo' }).click();
  await expect(row.getByText('Logged', { exact: true })).toHaveCount(0);
  await expect(eaten).toHaveText(beforeConfirm());

  await row.getByRole('button', { name: `More for ${MEAL}` }).click();
  await row.getByRole('button', { name: 'Skip' }).click();
  await expect(row.getByText('Skipped', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Undo' }).click();
  await expect(row.getByText('Skipped', { exact: true })).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Confirm' })).toBeVisible();

  // Clean up: remove the plan item on the Week tab.
  await removePlannedSnacks(page, MEAL);
});

function dayOffset(n: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date(Date.now() - 4 * 3_600_000));
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

test('opens a past day, and adds, edits and deletes its entries there', async ({ page }) => {
  test.slow(); // many page loads
  await setProfile(page);
  const day = dayOffset(-10);
  await page.goto(`/today?day=${day}`);
  const total = page.getByRole('region', { name: 'Day total' });
  const eaten = total.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');
  // A missed day earns no deficit.
  await expect(total.getByText('No deficit', { exact: true })).toBeVisible();
  await expect(total.getByText('No food logged, so this day counts as no deficit.')).toBeVisible();

  // Add food logs on the day shown.
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Old toast');
  await addFood.getByLabel('Energy (kcal)').fill('300');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await expect(eaten).toHaveText('300 kcal');
  await expect(total.getByText('Only 300 kcal logged, so this day counts as no deficit.')).toBeVisible();

  await page.getByRole('button', { name: 'Edit Old toast' }).click();
  const edit = page.getByRole('form', { name: 'Edit Old toast' });
  await edit.getByLabel('Energy (kcal)').fill('250');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(eaten).toHaveText('250 kcal');
  await expect(page).toHaveURL(new RegExp(`day=${day}`));

  await page.getByRole('button', { name: 'Edit Old toast' }).click();
  await page.getByRole('button', { name: 'Delete Old toast' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Old toast' })).toHaveCount(0);
  await expect(eaten).toHaveText('0 kcal');

  // The arrows step a day at a time, and Today goes back.
  await page.getByRole('link', { name: 'Next day' }).click();
  await expect(page).toHaveURL(new RegExp(`day=${dayOffset(-9)}`));
  await page.getByRole('link', { name: 'Previous day' }).click();
  await expect(page).toHaveURL(new RegExp(`day=${day}`));
  // A key press, since the dev server's badge covers the first tab.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Today' }).press('Enter');
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
});

test('rates a day gone by, and the day and week follow', async ({ page }) => {
  test.slow(); // many page loads
  await setProfile(page);
  const day = dayOffset(-20);
  await page.goto(`/today?day=${day}`);
  const total = page.getByRole('region', { name: 'Day total' });
  const rate = page.getByRole('group', { name: 'How did this day really go?' });
  const option = (name: string) => rate.getByRole('button', { name, exact: true });
  await expect(option('Normal')).toHaveAttribute('aria-pressed', 'true');
  // Nothing is logged, so there is no log to go by.
  await expect(option('As logged')).toHaveCount(0);

  await option('Blowout').click();
  await expect(option('Blowout')).toHaveAttribute('aria-pressed', 'true');
  await expect(total.getByText('1,000 kcal over', { exact: true })).toBeVisible();
  await expect(total.getByText('You rated this day Blowout, so it counts as 1,000 kcal over what you burnt.')).toBeVisible();
  await expect(page.locator(`a[href="/today?day=${day}"]`).filter({ hasText: '+1,000' })).toBeVisible();

  // The next day keeps its own, automatic choice.
  await page.getByRole('link', { name: 'Next day' }).click();
  await expect(page).toHaveURL(new RegExp(`day=${dayOffset(-19)}`));
  await expect(option('Normal')).toHaveAttribute('aria-pressed', 'true');
  await expect(option('Blowout')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('link', { name: 'Previous day' }).click();
  await expect(option('Blowout')).toHaveAttribute('aria-pressed', 'true');

  // A light day logged in full gets its deficit back.
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Rated soup');
  await addFood.getByLabel('Energy (kcal)').fill('300');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await option('As logged').click();
  await expect(option('As logged')).toHaveAttribute('aria-pressed', 'true');
  await expect(total.getByText(/^[\d,]+ kcal deficit$/)).toBeVisible();
  await expect(total.getByText(/^Only 300 kcal logged, so it counts at your minimum \([\d,]+\)\.$/)).toBeVisible();
});

test('rating a day needs a connection', async ({ page, context }) => {
  await setProfile(page);
  await page.goto(`/today?day=${dayOffset(-21)}`);
  const rate = page.getByRole('group', { name: 'How did this day really go?' });
  await expect(rate.getByRole('button', { name: 'Big' })).toBeEnabled();
  await context.setOffline(true);
  await expect(rate.getByRole('button', { name: 'Big' })).toBeDisabled();
  await expect(rate.getByText('Rating a day needs a connection.')).toBeVisible();
  await context.setOffline(false);
});

test('sends today and days ahead to the plain Today address', async ({ page }) => {
  await setProfile(page);
  for (const day of [dayOffset(0), dayOffset(2), 'nonsense']) {
    await page.goto(`/today?day=${day}`);
    await expect(page).toHaveURL(/\/today$/);
  }
  // The previous-day arrow from today opens yesterday.
  await page.getByRole('link', { name: 'Previous day' }).click();
  await expect(page).toHaveURL(new RegExp(`day=${dayOffset(-1)}`));
  await expect(page.getByRole('region', { name: 'Day total' })).toBeVisible();
});

test('the day arrows say which day they open', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  const days = page.getByRole('navigation', { name: 'Days' });
  const back = days.getByRole('link', { name: /^Previous day/ });
  await expect(back).toHaveAccessibleName(/^Previous day, (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/);
  await expect(days.getByRole('link', { name: /^Next day/ })).toHaveCount(0);

  await back.click();
  const forward = days.getByRole('link', { name: /^Next day/ });
  await expect(forward).toHaveText('Today');
  await expect(forward).toHaveAccessibleName('Next day, today');

  // The longest day name must not push the gear onto a second line.
  const h1 = page.getByRole('heading', { level: 1 });
  for (let i = 0; i < 6 && (await h1.textContent()) !== 'Wednesday'; i++) {
    const prev = days.getByRole('link', { name: /^Previous day/ });
    const weekday = ((await prev.getAttribute('aria-label')) ?? '').replace('Previous day, ', '');
    await prev.click();
    await expect(h1).toHaveText(weekday);
  }
  await expect(h1).toHaveText('Wednesday');
  const h1Box = (await h1.boundingBox())!;
  const gearBox = (await page.getByRole('link', { name: 'Settings', exact: true }).boundingBox())!;
  expect(h1Box.x + h1Box.width).toBeLessThanOrEqual(gearBox.x);
  expect(await h1.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Both arrows share one row and stay on screen.
  const viewportWidth = page.viewportSize()!.width;
  const backBox = (await days.getByRole('link', { name: /^Previous day/ }).boundingBox())!;
  const forwardBox = (await days.getByRole('link', { name: /^Next day/ }).boundingBox())!;
  expect(Math.abs(backBox.y + backBox.height / 2 - (forwardBox.y + forwardBox.height / 2))).toBeLessThanOrEqual(2);
  expect(forwardBox.x + forwardBox.width).toBeLessThanOrEqual(viewportWidth);
  expect(backBox.x).toBeGreaterThanOrEqual(0);
});

test('Add food opens with its main buttons in view', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const work = page.getByRole('button', { name: 'Work it out' });
  const photo = page.getByRole('button', { name: 'Snap a photo' });
  await expect(work).toBeVisible();
  await expect(photo).toBeVisible();
  // The sheet scrolls into view as it opens, so measure until it settles.
  await expect(async () => {
    const a = (await work.boundingBox())!;
    const b = (await photo.boundingBox())!;
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(2);
  }).toPass();
  await expect(async () => {
    const w = (await work.boundingBox())!;
    const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(w.y + w.height).toBeLessThanOrEqual(nav.y);
  }).toPass();
  await expect(page.getByRole('form', { name: 'Log a saved meal' })).toBeHidden();
});

test('after working it out, Log it is in view', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByRole('textbox', { name: 'What did you eat?' }).fill('2 egg, 50 g bread');
  await page.getByRole('button', { name: 'Work it out' }).click();
  const logIt = page.getByRole('button', { name: 'Log it' });
  await expect(logIt).toBeVisible();
  await expect(async () => {
    const l = (await logIt.boundingBox())!;
    const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(l.y + l.height).toBeLessThanOrEqual(nav.y);
  }).toPass();
});

test('the photo note explains itself', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const hint = page.getByText('A photo now uses these words as a hint.');
  await expect(hint).toBeHidden();
  await expect(page.getByText('Photos need a connection.')).toBeHidden();
  await page.getByRole('textbox', { name: 'What did you eat?' }).fill('half portion');
  await expect(hint).toBeVisible();
});

test('a log says what it logged, with Undo', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const panel = page.locator('#quick-food');
  const box = page.getByRole('textbox', { name: 'What did you eat?' });
  await box.fill('2 egg, 50 g bread');
  await page.getByRole('button', { name: 'Work it out' }).click();
  await page.getByRole('button', { name: 'Log it' }).click();

  const status = panel.getByRole('status');
  await expect(status).toContainText(/^Logged [\d,]+ kcal: 2 egg, 50 g bread\./);
  await expect(status).toContainText(/left to eat|Nothing left to eat/);
  await expect(box).toHaveValue('');
  await expect(box).toBeEditable();
  const entries = page.getByRole('region', { name: 'Today’s entries' });
  await expect(entries.getByText('2 egg, 50 g bread')).toBeVisible();

  await status.getByRole('button', { name: 'Undo' }).click();
  await expect(status).toHaveText('Removed 2 egg, 50 g bread.');
  await expect(status.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(entries.getByText('2 egg, 50 g bread')).toHaveCount(0);
});

test('a saved meal and manual kcal confirm too', async ({ page }) => {
  await setProfile(page);
  await buildMeal(page, 'Confirm porridge', '50 g oats');
  await page.goto('/today');
  const eaten = page.locator('dt:has-text("Eaten") + dd');
  await expect(eaten).toHaveText('0 kcal');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  const status = page.locator('#quick-food').getByRole('status');

  await page.getByText('Log a saved meal', { exact: true }).click();
  const saved = page.getByRole('form', { name: 'Log a saved meal' });
  const meal = saved.getByRole('combobox');
  const name = ((await meal.locator('option').first().textContent()) ?? '').replace(/ \(.*\)$/, '');
  await saved.getByLabel('Portions', { exact: true }).fill('1');
  // Scroll past the panel top, so the note would land off screen unless it brings itself into view.
  await page.evaluate(() => window.scrollBy(0, 400));
  await saved.getByRole('button', { name: 'Log meal' }).click();
  await expect(status).toContainText(/^Logged [\d,]+ kcal: .+\./);
  await expect(async () => {
    const box = await status.boundingBox();
    const tabs = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(tabs).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
    expect(box!.y + box!.height).toBeLessThanOrEqual(tabs!.y);
  }).toPass();
  await expect(status).toContainText(name);
  await status.getByRole('button', { name: 'Undo' }).click();
  await expect(status).toContainText(/^Removed .+\./);
  await expect(status.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(eaten).toHaveText('0 kcal');

  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Toast');
  await addFood.getByLabel('Energy (kcal)').fill('300');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await expect(status).toContainText('Logged 300 kcal: Toast.');
  await status.getByRole('button', { name: 'Undo' }).click();
  await expect(status).toHaveText('Removed Toast.');
  await expect(eaten).toHaveText('0 kcal');
});

test('a past day confirms without a room line', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('link', { name: /^Previous day/ }).click();
  await expect(page).toHaveURL(/day=/);
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Apple');
  await addFood.getByLabel('Energy (kcal)').fill('100');
  await addFood.getByRole('button', { name: 'Log food' }).click();

  const status = page.locator('#quick-food').getByRole('status');
  await expect(status).toContainText('Logged 100 kcal: Apple.');
  await expect(status).not.toContainText('left to eat');
  await expect(page.getByRole('listitem').filter({ hasText: 'Apple' })).toBeVisible();
  await status.getByRole('button', { name: 'Undo' }).click();
  await expect(status).toHaveText('Removed Apple.');
});
