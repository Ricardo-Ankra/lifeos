import { expect, test, type Locator, type Page } from '@playwright/test';
import { addDays } from '../src/domain/dates';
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
  await expect(page.getByRole('button', { name: "Copy last week's meals" })).toHaveCount(0);
  const first = page.url();
  await page.getByRole('link', { name: 'Next week' }).click();
  await expect(page).not.toHaveURL(first);
  await page.getByRole('button', { name: "Copy last week's meals" }).click();
  await expect(page.getByRole('button', { name: "Copy last week's meals" })).toHaveCount(0);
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

const SESSION = 'Week test legs';

/** A finished gym session of 40 minutes today, so the Week tab has one to plan from. */
async function logSession(page: Page) {
  await page.goto('/gym');
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByLabel('Session name').fill(SESSION);
  await page.getByRole('button', { name: 'Add exercise' }).click();
  await page.getByRole('button', { name: 'Back squat', exact: true }).click();
  await page.getByLabel('Back squat set 1 weight (kg)').fill('80');
  await page.getByLabel('Back squat set 1 reps').fill('5');
  await page.getByRole('checkbox', { name: 'Back squat set 1 done' }).check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Minutes').fill('40');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

async function deleteLoggedSession(page: Page) {
  await page.goto('/today');
  await page.getByRole('listitem').filter({ hasText: SESSION }).getByRole('link').click();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today(\?|$)/);
}

const workoutsPanel = (page: Page) => page.getByRole('region', { name: 'Workouts' });
const workoutRows = (page: Page) => workoutsPanel(page).getByRole('listitem');
const workoutRow = (page: Page, name: string) => workoutRows(page).filter({ hasText: name });
const workoutForm = (page: Page) => page.getByRole('form', { name: 'Add a workout' });
/** The strip's line for the week with its planned workouts done. */
const plannedForecast = (page: Page) =>
  page.getByRole('region', { name: 'Week forecast' }).locator('dt:text-is("With your planned workouts") + dd');
/** A week's days carry the mark when their label ends in "workout". */
const marked = /, workout$/;

async function openWorkoutForm(page: Page) {
  await workoutsPanel(page).getByRole('button', { name: 'Add a workout' }).click();
  await expect(workoutForm(page)).toBeVisible();
}

/** A full tap target at 360 px. */
async function expectTapTarget(target: Locator) {
  const box = await target.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
}

/** The estimate the blank burn field offers, once it shows one. */
async function estimateShown(form: Locator): Promise<number> {
  const field = form.getByLabel('Burnt (kcal)');
  await expect(field).toHaveAttribute('placeholder', /^about \d+$/);
  return Number((await field.getAttribute('placeholder'))?.replace('about ', ''));
}

/** The burn a row shows, in kcal. */
const burnOf = async (row: Locator) => Number(/about ([\d,]+) kcal/.exec(await row.innerText())?.[1].replace(/,/g, ''));

/** Removes every planned workout of the shown week. */
async function removeWorkouts(page: Page) {
  for (let day = 0; day < 7; day++) {
    await openDay(page, day);
    const rows = workoutRows(page);
    while ((await rows.count()) > 0) {
      const before = await rows.count();
      await rows.first().getByRole('button', { name: /^More for / }).click();
      await rows.first().getByRole('button', { name: 'Remove' }).click();
      await expect(rows).toHaveCount(before - 1);
    }
  }
}

test('plans workouts on two days, changes one, and copies the week', async ({ page }) => {
  test.slow(); // many page loads and saves
  await setProfile(page);
  await logSession(page);
  await openNextWeek(page);
  const monday = new URL(page.url()).searchParams.get('start') as string;
  await expect(workoutsPanel(page)).toContainText('Nothing planned.');
  await expect(dayLinks(page).nth(0)).not.toHaveAccessibleName(marked);
  await expect(plannedForecast(page)).toHaveCount(0);

  await openWorkoutForm(page);
  const form = workoutForm(page);
  const choice = form.getByRole('combobox', { name: 'Workout', exact: true });
  await choice.selectOption({ label: 'Something else' });
  await expect(form.getByLabel('Minutes')).toHaveValue('');
  await choice.selectOption({ label: SESSION });
  await expect(form.getByLabel('Minutes')).toHaveValue('40');
  await expect(form.getByRole('radio', { name: 'Normal' })).toBeChecked();
  // Its burn was estimated, so the field stays blank and offers the estimate.
  await expect(form.getByLabel('Burnt (kcal)')).toHaveValue('');
  await estimateShown(form);
  await expectTapTarget(choice);
  const chips = form.getByRole('group', { name: 'Days' }).getByRole('checkbox');
  await expect(chips).toHaveCount(7);
  for (const chip of await chips.all()) await expectTapTarget(chip);
  // The open day is ticked already.
  await expect(form.getByRole('checkbox', { name: /^Monday/ })).toBeChecked();
  await form.getByRole('checkbox', { name: /^Wednesday/ }).check();
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);

  await openWorkoutForm(page);
  await choice.selectOption({ label: 'HIIT' });
  await form.getByLabel('Minutes').fill('30');
  const before = await estimateShown(form);
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);

  await expect(workoutRows(page)).toHaveCount(2);
  await expect(workoutRow(page, SESSION)).toContainText(/40 min · about [\d,]+ kcal/);
  await expect(workoutRow(page, 'HIIT')).toContainText('30 min · about');
  expect(await burnOf(workoutRow(page, 'HIIT'))).toBe(before);
  await expect(dayLinks(page).nth(0)).toHaveAccessibleName(marked);
  await expect(dayLinks(page).nth(1)).not.toHaveAccessibleName(marked);
  await expect(dayLinks(page).nth(2)).toHaveAccessibleName(marked);
  await expect(plannedForecast(page)).toHaveText(/^[\d,]+( over, against| of) [\d,]+ deficit$/);

  // New minutes give a new estimate, and a new day moves it.
  const more = workoutRow(page, 'HIIT').getByRole('button', { name: 'More for HIIT' });
  await expectTapTarget(more);
  await more.click();
  await workoutRow(page, 'HIIT').getByRole('button', { name: 'Change' }).click();
  const change = page.getByRole('form', { name: 'Change HIIT' });
  await expect(change.getByLabel('Minutes')).toHaveValue('30');
  await expect(change.getByLabel('Burnt (kcal)')).toHaveValue('');
  await change.getByLabel('Minutes').fill('45');
  await change.getByLabel('Day', { exact: true }).fill(addDays(monday, 1));
  await change.getByRole('button', { name: 'Save' }).click();
  await expect(workoutRows(page)).toHaveCount(1);
  await openDay(page, 1);
  await expect(workoutRow(page, 'HIIT')).toContainText('45 min');
  expect(await burnOf(workoutRow(page, 'HIIT'))).toBeGreaterThan(before);
  await expect(dayLinks(page).nth(1)).toHaveAccessibleName(marked);

  // One week on is empty, so it offers last week's workouts.
  const copy = page.getByRole('button', { name: "Copy last week's workouts" });
  await expect(copy).toHaveCount(0);
  const first = page.url();
  await page.getByRole('link', { name: 'Next week' }).click();
  await expect(page).not.toHaveURL(first);
  await expect(page.getByRole('button', { name: "Copy last week's meals" })).toHaveCount(0);
  await copy.click();
  await expect(copy).toHaveCount(0);
  await expect(workoutRow(page, SESSION)).toHaveCount(1);
  await openDay(page, 1);
  await expect(workoutRow(page, 'HIIT')).toContainText('45 min');
  await openDay(page, 2);
  await expect(workoutRow(page, SESSION)).toHaveCount(1);

  await removeWorkouts(page);
  await expect(plannedForecast(page)).toHaveCount(0);
  const second = page.url();
  await page.getByRole('link', { name: 'Previous week' }).click();
  await expect(page).not.toHaveURL(second);
  await removeWorkouts(page);
  await expect(plannedForecast(page)).toHaveCount(0);
  await deleteLoggedSession(page);
});

test('skips a workout ahead of time and undoes it', async ({ page, context }) => {
  await setProfile(page);
  await openNextWeek(page);
  await openWorkoutForm(page);
  const form = workoutForm(page);
  await form.getByRole('combobox', { name: 'Workout', exact: true }).selectOption({ label: 'HIIT' });
  await form.getByLabel('Minutes').fill('30');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  const row = workoutRow(page, 'HIIT');
  await expect(row).toHaveCount(1);
  await expect(plannedForecast(page)).toHaveText(/\d/);

  await row.getByRole('button', { name: 'More for HIIT' }).click();
  await row.getByRole('button', { name: 'Skip' }).click();
  await expect(row.getByText('Skipped', { exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'More for HIIT' })).toHaveCount(0);
  await expect(dayLinks(page).nth(0)).not.toHaveAccessibleName(marked);
  await expect(plannedForecast(page)).toHaveCount(0);

  const undo = row.getByRole('button', { name: 'Undo skipping HIIT' });
  await expectTapTarget(undo);
  await undo.click();
  await expect(row.getByText('Skipped', { exact: true })).toHaveCount(0);
  await expect(dayLinks(page).nth(0)).toHaveAccessibleName(marked);
  await expect(plannedForecast(page)).toHaveText(/\d/);

  // Without a connection the skip waits on the phone, and the row takes nothing else until it is sent.
  await row.getByRole('button', { name: 'More for HIIT' }).click();
  await context.setOffline(true);
  await expect(row.getByRole('button', { name: 'Change' })).toBeDisabled();
  await expect(row.getByRole('button', { name: 'Remove' })).toBeDisabled();
  await row.getByRole('button', { name: 'Skip' }).click();
  await expect(row.getByText('waiting to sync')).toBeVisible();
  await expect(row.getByRole('button')).toHaveCount(0);
  await context.setOffline(false);
  await expect(row.getByText('Skipped', { exact: true })).toBeVisible();
  await expect(row.getByText('waiting to sync')).toHaveCount(0);
  await row.getByRole('button', { name: 'Undo' }).click();
  await expect(row.getByText('Skipped', { exact: true })).toHaveCount(0);

  await removeWorkouts(page);
});

test('keeps what was typed when a planned workout is refused', async ({ page }) => {
  await setProfile(page);
  await openNextWeek(page);
  await openWorkoutForm(page);
  const form = workoutForm(page);
  await form.getByRole('combobox', { name: 'Workout', exact: true }).selectOption({ label: 'Something else' });
  // Everything that is wrong is said at once, each under its own field.
  await form.getByRole('checkbox', { name: /^Monday/ }).uncheck();
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText([
    'Enter a name, or choose an activity.',
    'Duration must be from 1 to 1,440 minutes.',
    'Enter the energy.',
    'Choose from 1 to 7 days.',
  ]);

  await form.getByLabel('Name').fill('Padel');
  await form.getByLabel('Minutes').fill('60');
  await form.getByRole('checkbox', { name: /^Monday/ }).check();
  await form.getByRole('checkbox', { name: /^Wednesday/ }).check();
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText('Enter the energy.');
  await expect(form.getByLabel('Name')).toHaveValue('Padel');
  await expect(form.getByRole('checkbox', { name: /^Monday/ })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: /^Wednesday/ })).toBeChecked();

  // A refusal from the server keeps it all as well.
  const long = 'P'.repeat(201);
  await form.getByLabel('Name').fill(long);
  await form.getByLabel('Burnt (kcal)').fill('400');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText('Keep the name to 200 characters.');
  await expect(form.getByLabel('Name')).toHaveValue(long);
  await expect(form.getByLabel('Minutes')).toHaveValue('60');
  await expect(form.getByLabel('Burnt (kcal)')).toHaveValue('400');
  await expect(form.getByRole('checkbox', { name: /^Wednesday/ })).toBeChecked();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(workoutRows(page)).toHaveCount(0);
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
  const addWorkout = workoutsPanel(page).getByRole('button', { name: 'Add a workout' });
  await expect(add).toBeEnabled();
  await expect(addWorkout).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toHaveCount(1);
  await expect(add).toBeDisabled();
  await expect(addWorkout).toBeDisabled();
  await context.setOffline(false);
  await expect(add).toBeEnabled();
  await expect(addWorkout).toBeEnabled();
  await expect(page.getByText("You're offline. This needs a connection.")).toHaveCount(0);
});
