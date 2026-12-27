import { expect, test, type Page } from '@playwright/test';
import { addDays, formatLogDay, formatLongDay, logDayFor } from '../src/domain/dates';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

/** From Today to the session screen, the way the owner gets there. */
async function openGym(page: Page) {
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  await page.getByRole('link', { name: 'Start a gym session' }).click();
  await expect(page).toHaveURL(/\/gym$/);
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();
}

const weight = (page: Page, exercise: string, set: number) => page.getByLabel(`${exercise} set ${set} weight (kg)`);
const reps = (page: Page, exercise: string, set: number) => page.getByLabel(`${exercise} set ${set} reps`);
const done = (page: Page, exercise: string, set: number) => page.getByRole('checkbox', { name: `${exercise} set ${set} done` });

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
const yesterday = () => addDays(logDayFor(new Date()), -1);

/** Opens the latest finished session of that name from the day shown. */
async function openSession(page: Page, name: string) {
  await row(page, name).first().getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Edit session', level: 1 })).toBeVisible();
}

/** From the day it is on, and back there. */
async function deleteSession(page: Page, name: string) {
  await openSession(page, name);
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today(\?|$)/);
}

test('logs a session set by set, and names a new best the next time', async ({ page }) => {
  await setProfile(page);
  await openGym(page);
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByLabel('Session name').fill('Chest day');

  await page.getByRole('button', { name: 'Add exercise' }).click();
  // Opening the list does not bring the keyboard up over it.
  await expect(page.getByRole('searchbox', { name: 'Find an exercise' })).not.toBeFocused();
  await page.getByRole('searchbox', { name: 'Find an exercise' }).fill('bench');
  await page.getByRole('button', { name: 'Bench press', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Finish' })).toBeDisabled();
  await expect(page.getByText('Tick a set to finish.')).toBeVisible();

  // A tick without figures says why it does not take.
  await done(page, 'Bench press', 1).click();
  await expect(done(page, 'Bench press', 1)).not.toBeChecked();
  await expect(page.getByText('Enter a weight.')).toBeVisible();

  await weight(page, 'Bench press', 1).fill('80');
  await reps(page, 'Bench press', 1).fill('5');
  await done(page, 'Bench press', 1).check();
  await page.getByRole('button', { name: 'Add set' }).click();
  await expect(done(page, 'Bench press', 2)).toBeFocused();
  await expect(weight(page, 'Bench press', 2)).toHaveValue('80');
  await weight(page, 'Bench press', 2).fill('82,5');
  await done(page, 'Bench press', 2).check();
  // Nothing from before this session to beat.
  await expect(page.getByText('New best')).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel('Session name')).toHaveValue('Chest day');
  await expect(done(page, 'Bench press', 1)).toBeChecked();
  await expect(done(page, 'Bench press', 2)).toBeChecked();
  await expect(weight(page, 'Bench press', 2)).toHaveValue('82,5');

  // A ticked set with a bad figure holds Finish back, so it is never dropped.
  await weight(page, 'Bench press', 2).fill('825');
  await expect(page.getByText('Fix the figures marked in red first.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish' })).toBeDisabled();
  await weight(page, 'Bench press', 2).fill('82,5');

  await page.getByRole('button', { name: 'Add set' }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText("1 set isn't ticked and won't be saved.")).toBeVisible();
  await page.getByLabel('Minutes').fill('40');
  await page.getByRole('button', { name: 'Save session' }).click();

  await expect(page.getByRole('heading', { name: 'Chest day', level: 1 })).toBeVisible();
  await expect(page.getByText('2 sets', { exact: true })).toBeVisible();
  await expect(page.getByText('40 min', { exact: true })).toBeVisible();
  await expect(page.getByText(/^[\d,]+ kcal, estimated$/)).toBeVisible();
  await expect(page.getByText('Waiting to send')).toHaveCount(0);

  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(page).toHaveURL(/\/today$/);
  const rows = page.getByRole('listitem').filter({ hasText: 'Chest day' });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('40 min');

  // The second session starts from the first.
  await openGym(page);
  await page.getByRole('button', { name: /^Chest day/ }).click();
  await expect(page.getByText('last: 80 kg x 5, 82.5 kg x 5')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(done(page, 'Bench press', 1)).not.toBeChecked();
  await expect(done(page, 'Bench press', 2)).not.toBeChecked();
  await done(page, 'Bench press', 1).check();
  await expect(page.getByText('New best')).toHaveCount(0);
  await weight(page, 'Bench press', 2).fill('85');
  await done(page, 'Bench press', 2).check();
  await expect(page.getByText('New best')).toBeVisible();

  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Burnt (kcal)').fill('9000');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Calories burned must be from 0 to 5,000 kcal.')).toBeVisible();
  await page.getByLabel('Burnt (kcal)').fill('300');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Bench press: estimated 1 rep max')).toBeVisible();
  await expect(page.getByText('300 kcal', { exact: true })).toBeVisible();
  await expect(page.getByText('Waiting to send')).toHaveCount(0);

  // A session thrown away leaves nothing behind.
  await openGym(page);
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Discard session' }).click();
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();

  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(rows).toHaveCount(2);
  for (const left of [1, 0]) {
    await deleteSession(page, 'Chest day');
    await expect(rows).toHaveCount(left);
  }
});

test('the clock is right after time away, and only a day gone by has its own address', async ({ page }) => {
  await setProfile(page);
  await page.goto('/gym?day=2999-01-01');
  await expect(page).toHaveURL(/\/gym$/);

  await page.clock.install();
  await page.reload();
  await page.getByRole('button', { name: 'Start empty' }).click();
  await expect(page.getByRole('timer')).toHaveText('0 min');
  // Timers fire once at most, as after the phone has been locked.
  await page.clock.fastForward('32:30');
  await expect(page.getByRole('timer')).toHaveText('32 min');

  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Discard session' }).click();
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();
});

/** An empty session with one exercise in it, straight from the session screen. */
async function startWith(page: Page, exercise: string) {
  await page.goto('/gym');
  await page.getByRole('button', { name: 'Start empty' }).click();
  await addExercise(page, exercise);
}

async function addExercise(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add exercise' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function discard(page: Page) {
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Discard session' }).click();
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();
}

test('what was typed to finish with outlasts adding an exercise, and closing the panel', async ({ page }) => {
  await setProfile(page);
  await page.clock.install();
  await startWith(page, 'Bench press');
  await weight(page, 'Bench press', 1).fill('80');
  await reps(page, 'Bench press', 1).fill('5');
  await page.clock.fastForward('10:00');
  await done(page, 'Bench press', 1).check();

  const minutes = page.getByLabel('Minutes');
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(minutes).toHaveValue('10');
  // Minutes nobody typed follow the ticks, across the list of exercises too.
  await addExercise(page, 'Deadlift');
  await expect(minutes).toHaveValue('10');
  await weight(page, 'Deadlift', 1).fill('100');
  await reps(page, 'Deadlift', 1).fill('5');
  await page.clock.fastForward('05:00');
  await done(page, 'Deadlift', 1).check();
  await expect(minutes).toHaveValue('15');

  await minutes.fill('40');
  await page.getByLabel('Burnt (kcal)').fill('300');
  await page.getByRole('radio', { name: 'Hard' }).check({ force: true });
  const expectTyped = async () => {
    await expect(minutes).toHaveValue('40');
    await expect(page.getByLabel('Burnt (kcal)')).toHaveValue('300');
    await expect(page.getByRole('radio', { name: 'Hard' })).toBeChecked();
  };
  await addExercise(page, 'Shrug');
  await expectTyped();
  await page.getByRole('button', { name: 'Back to the sets' }).click();
  await expect(minutes).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expectTyped();

  await discard(page);
});

test('a ticked set is never removed without asking', async ({ page }) => {
  await setProfile(page);
  await startWith(page, 'Bench press');
  for (const [i, kg] of ['80', '82,5', '85'].entries()) {
    if (i > 0) await page.getByRole('button', { name: 'Add set to Bench press' }).click();
    await weight(page, 'Bench press', i + 1).fill(kg);
    await reps(page, 'Bench press', i + 1).fill('5');
  }
  await done(page, 'Bench press', 2).check();
  const more = page.getByRole('button', { name: 'More for Bench press' });
  const bin = (set: number) => page.getByRole('button', { name: `Remove Bench press set ${set}` });
  const boxes = page.getByRole('checkbox');

  // Ticked: asked first, and Keep it goes back to the bin.
  await more.click();
  await bin(2).click();
  await expect(weight(page, 'Bench press', 2)).toHaveValue('82,5');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(bin(2)).toBeFocused();
  await more.click();
  await expect(done(page, 'Bench press', 2)).toBeChecked();
  await expect(boxes).toHaveCount(3);

  // Not ticked: one tap, and the bins are put away.
  await more.click();
  await bin(1).click();
  await expect(boxes).toHaveCount(2);
  await expect(weight(page, 'Bench press', 1)).toHaveValue('82,5');
  await expect(done(page, 'Bench press', 1)).toBeChecked();

  await more.click();
  await bin(1).click();
  await page.getByRole('button', { name: 'Remove set', exact: true }).click();
  await expect(boxes).toHaveCount(1);
  await expect(weight(page, 'Bench press', 1)).toHaveValue('85');

  // A set takes its error with it.
  await page.getByRole('button', { name: 'Add set to Bench press' }).click();
  await page.getByRole('button', { name: 'Add set to Bench press' }).click();
  for (const set of [2, 3]) await reps(page, 'Bench press', set).fill('');
  await done(page, 'Bench press', 2).click();
  const error = page.getByText('Reps must be a whole number from 1 to 200.');
  await expect(error).toBeVisible();
  await more.click();
  await bin(2).click();
  await expect(boxes).toHaveCount(2);
  await expect(error).toHaveCount(0);

  // Moving puts the bins away too, so the next tap where the tick was ticks.
  await addExercise(page, 'Deadlift');
  await more.click();
  await page.getByRole('button', { name: 'Move Bench press down' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Deadlift', 'Bench press']);
  await done(page, 'Bench press', 1).check();
  await expect(weight(page, 'Bench press', 1)).toHaveValue('85');

  // Keep it returns to whichever button asked.
  await more.click();
  await page.getByRole('button', { name: 'Remove Bench press', exact: true }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Remove Bench press', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Discard' })).toBeFocused();
  await discard(page);
});

/** One set of 80 kg x 5, ticked and typed in, ready to finish. */
async function fillSet(page: Page, exercise: string) {
  await weight(page, exercise, 1).fill('80');
  await reps(page, exercise, 1).fill('5');
  await done(page, exercise, 1).check();
}

/** Finishes the session on the screen and waits for the server to have it. */
async function finish(page: Page, minutes: string) {
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Minutes').fill(minutes);
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

test('a session in progress shows on Today, and Continue opens it', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await expect(page.getByRole('region', { name: 'Gym sessions' })).toHaveCount(0);
  await startWith(page, 'Back squat');
  await page.getByLabel('Session name').fill('Leg day');
  await fillSet(page, 'Back squat');

  await page.getByRole('link', { name: 'Back to Today' }).click();
  const status = page.getByRole('region', { name: 'Gym sessions' });
  await expect(status).toContainText('Leg day');
  await expect(status).toContainText('0 min');
  await status.getByRole('link', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/gym$/);
  await expect(page.getByLabel('Session name')).toHaveValue('Leg day');
  await expect(weight(page, 'Back squat', 1)).toHaveValue('80');
  await expect(done(page, 'Back squat', 1)).toBeChecked();
  await discard(page);
  await page.goto('/today');
  await expect(status).toHaveCount(0);
});

test('a finished session is corrected and deleted from its row', async ({ page, context }) => {
  test.slow(); // many page loads
  await setProfile(page);
  await startWith(page, 'Back squat');
  await page.getByLabel('Session name').fill('Leg day');
  await fillSet(page, 'Back squat');
  await finish(page, '40');
  await page.getByRole('link', { name: 'Back to Today' }).click();

  await openSession(page, 'Leg day');
  await expect(page.getByRole('timer')).toHaveCount(0);
  // Still an estimate, so the field is blank and the figure stands beside it.
  await expect(page.getByLabel('Burnt (kcal)')).toHaveValue('');
  await expect(page.getByText(/^Estimated at [\d,]+ kcal now\./)).toBeVisible();
  await weight(page, 'Back squat', 1).fill('90');
  await page.getByLabel('Minutes').fill('30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(row(page, 'Leg day')).toContainText('30 min');
  await expect(row(page, 'Leg day')).toContainText('estimate');
  await expect(page.getByRole('form', { name: /^Edit Leg day/ })).toHaveCount(0);

  // Going back finds the day as it is now, not as it was before the change.
  await page.goBack();
  await expect(page).toHaveURL(/\/today$/);
  await expect(row(page, 'Leg day')).toContainText('30 min');

  await openSession(page, 'Leg day');
  await expect(weight(page, 'Back squat', 1)).toHaveValue('90');
  await expect(page.getByLabel('Minutes')).toHaveValue('30');

  // What was typed outlasts the list of exercises.
  await page.getByLabel('Minutes').fill('45');
  await page.getByLabel('Burnt (kcal)').fill('300');
  await page.getByRole('radio', { name: 'Hard' }).check({ force: true });
  await addExercise(page, 'Deadlift');
  await expect(page.getByLabel('Minutes')).toHaveValue('45');
  await expect(page.getByLabel('Burnt (kcal)')).toHaveValue('300');
  await expect(page.getByRole('radio', { name: 'Hard' })).toBeChecked();
  await fillSet(page, 'Deadlift');
  await expect(page.getByText('New best')).toHaveCount(0);

  // Without a connection it can be read but not saved.
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Delete session' })).toBeDisabled();
  await context.setOffline(false);

  // To another day, never one ahead.
  const today = logDayFor(new Date());
  await page.getByLabel('Day', { exact: true }).fill(addDays(today, 1));
  await save.click();
  await expect(page.getByText('Choose today or an earlier day.')).toBeVisible();
  await page.getByLabel('Day', { exact: true }).fill(yesterday());
  await save.click();
  await expect(page).toHaveURL(new RegExp(`/today\\?day=${yesterday()}$`));
  await expect(row(page, 'Leg day')).toContainText('45 min');
  await expect(row(page, 'Leg day')).toContainText('300');
  await expect(row(page, 'Leg day')).not.toContainText('estimate');

  await openSession(page, 'Leg day');
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Delete session' })).toBeFocused();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(new RegExp(`/today\\?day=${yesterday()}$`));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(row(page, 'Leg day')).toHaveCount(0);
});

/** From yesterday's view to the session screen for that day. */
async function openGymYesterday(page: Page) {
  await page.goto(`/today?day=${yesterday()}`);
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  await expect(page.getByRole('link', { name: 'Start a gym session' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Log a gym session' }).click();
  await expect(page).toHaveURL(new RegExp(`/gym\\?day=${yesterday()}$`));
}

const finishPanel = (page: Page) => page.getByRole('region', { name: 'Time and burn' });

test('a session left open past 04:00 names the day it will be saved on, wherever it shows', async ({ page, context }) => {
  await setProfile(page);
  const day = logDayFor(new Date());
  const dayName = formatLongDay(day);
  await page.clock.install({ time: new Date(`${day}T18:00:00+02:00`) });
  await startWith(page, 'Bench press');
  await fillSet(page, 'Bench press');
  await page.getByRole('button', { name: 'Finish' }).click();
  const today = await context.newPage();
  await today.goto('/today');
  const status = today.getByRole('region', { name: 'Gym sessions' });

  // Both screens stay open through the night. Until 04:00 it is still the same day.
  await page.clock.fastForward('09:55:00');
  await expect(status).toContainText(/59\d min/);
  await expect(status).not.toContainText(dayName);
  await expect(page.getByRole('timer')).toHaveText(/59\d min/);
  await expect(page.getByText(dayName)).toHaveCount(0);

  await page.clock.fastForward('10:00');
  await expect(status).toContainText(`For ${dayName} · 60`);
  await expect(page.locator('header').getByText(dayName, { exact: true })).toBeVisible();
  await expect(finishPanel(page)).toContainText(`This session will be saved on ${dayName}.`);

  // Opened again, it says so from the start.
  await status.getByRole('link', { name: 'Continue' }).click();
  await expect(today.locator('header').getByText(dayName, { exact: true })).toBeVisible();
  await today.close();
  await discard(page);
});

test('a session is on Today at the time it began, not when it was sent', async ({ page }) => {
  await setProfile(page);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add food', expanded: false }).click();
  await page.getByText('Enter kcal yourself', { exact: true }).click();
  const addFood = page.getByRole('form', { name: 'Add food' });
  await addFood.getByLabel('Name').fill('Protein shake');
  await addFood.getByLabel('Energy (kcal)').fill('200');
  await addFood.getByRole('button', { name: 'Log food' }).click();
  await expect(row(page, 'Protein shake')).toHaveCount(1);

  // Just after the day turns over, so it began before the shake at whatever hour this runs.
  await page.clock.install({ time: new Date(`${logDayFor(new Date())}T04:00:30+02:00`) });
  await startWith(page, 'Bench press');
  await page.getByLabel('Session name').fill('Early push');
  await fillSet(page, 'Bench press');
  await finish(page, '40');
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(row(page, 'Early push')).toContainText(/04:0\d · 40 min/);
  const entries = page.getByRole('region', { name: 'Today’s entries' }).getByRole('listitem');
  await expect(entries).toHaveText([/Early push/, /Protein shake/]);

  await deleteSession(page, 'Early push');
  await page.getByRole('button', { name: 'Edit Protein shake' }).click();
  await page.getByRole('button', { name: 'Delete Protein shake' }).click();
  await expect(row(page, 'Protein shake')).toHaveCount(0);
});

test('a session that could not be sent is tried again a minute later', async ({ page }) => {
  await setProfile(page);
  await page.clock.install();
  await startWith(page, 'Bench press');
  await page.getByLabel('Session name').fill('Weak signal');
  await fillSet(page, 'Bench press');
  // The phone counts as connected throughout, so nothing else sets off another try.
  await page.route('**/gym', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  const failed = page.waitForEvent('requestfailed', (request) => request.method() === 'POST');
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Minutes').fill('40');
  await page.getByRole('button', { name: 'Save session' }).click();
  await failed;
  await expect(page.getByText('Waiting to send', { exact: true })).toBeVisible();

  await page.unroute('**/gym');
  await page.clock.fastForward('01:00');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await deleteSession(page, 'Weak signal');
});

test('says so when the phone will not save, and still logs the session', async ({ page }) => {
  const warning = page.getByRole('alert').filter({
    hasText: "This phone isn't letting LifeOS save. If the app closes, this session is lost.",
  });
  await setProfile(page);
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('lifeos-gym')) throw new DOMException('Full for the test.', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  await page.goto('/gym');
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();
  // Nothing to lose yet.
  await expect(warning).toHaveCount(0);
  await page.getByRole('button', { name: 'Start empty' }).click();
  await expect(warning).toBeVisible();

  await page.getByLabel('Session name').fill('Full phone');
  await addExercise(page, 'Bench press');
  await fillSet(page, 'Bench press');
  await expect(warning).toBeVisible();
  await finish(page, '40');
  await expect(warning).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await deleteSession(page, 'Full phone');
});

test('says so when a session on the phone cannot be read, and keeps its text', async ({ page }) => {
  await setProfile(page);
  await page.goto('/gym');
  await expect(page.getByRole('button', { name: 'Start empty' })).toBeVisible();
  const warning = page.getByText("A session saved on this phone couldn't be read, so it isn't shown.");
  await expect(warning).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem('lifeos-gym-draft', '{"v":1,"draft":{"name":"Half a sess'));
  await page.reload();
  await expect(warning).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start empty' })).toBeVisible();
  // Set aside before its place is used again.
  await startWith(page, 'Bench press');
  expect(await page.evaluate(() => localStorage.getItem('lifeos-gym-draft-unreadable'))).toContain('Half a sess');
  await discard(page);
});

test('logs a session on an earlier day, without a clock', async ({ page, context }) => {
  await setProfile(page);
  await openGymYesterday(page);
  const dayName = formatLongDay(yesterday());
  await expect(page.getByText(dayName)).toBeVisible();
  await page.getByRole('button', { name: 'Start empty' }).click();
  await expect(page.getByText(dayName)).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.getByLabel('Session name').fill('Late legs');
  await addExercise(page, 'Back squat');
  await fillSet(page, 'Back squat');

  // Today names the day in place of the minutes, and Continue comes back to it.
  await page.getByRole('link', { name: 'Back to Today' }).click();
  const status = page.getByRole('region', { name: 'Gym sessions' });
  await expect(status).toContainText(`For ${dayName}`);
  await expect(status).not.toContainText('min');
  await status.getByRole('link', { name: 'Continue' }).click();
  await expect(page.getByText(dayName)).toBeVisible();
  // So does asking again for the same day.
  await openGymYesterday(page);
  await expect(page.getByLabel('Session name')).toHaveValue('Late legs');

  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(finishPanel(page)).toContainText(`This session will be saved on ${dayName}.`);
  await expect(page.getByLabel('Minutes')).toHaveValue('');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Duration must be from 1 to 1,440 minutes.')).toBeVisible();
  await page.getByLabel('Minutes').fill('35');
  // Until it is sent, plain Today: a day gone by may not open without a connection.
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Waiting to send')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to Today' })).toHaveAttribute('href', '/today');
  await context.setOffline(false);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // The way out leads to the day the session is on.
  await page.getByRole('link', { name: `Back to ${formatLogDay(yesterday())}` }).click();
  await expect(page).toHaveURL(new RegExp(`/today\\?day=${yesterday()}$`));
  await expect(row(page, 'Late legs')).toContainText('35 min');
  // When on that day it was done is not known, and the time it was logged would be wrong.
  await expect(row(page, 'Late legs')).not.toContainText(/\d{2}:\d{2}/);
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Today’s entries' })).toBeVisible();
  await expect(row(page, 'Late legs')).toHaveCount(0);
  await page.goto(`/today?day=${yesterday()}`);
  await expect(row(page, 'Late legs')).toContainText('35 min');
  await deleteSession(page, 'Late legs');
  await expect(row(page, 'Late legs')).toHaveCount(0);
});

test('one session at a time: another day asks for the first to be finished', async ({ page }) => {
  await setProfile(page);
  await startWith(page, 'Back squat');
  await page.getByLabel('Session name').fill('Leg day');
  await openGymYesterday(page);
  await expect(page.getByText('Finish or discard Leg day first.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start empty' })).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/gym$/);
  await expect(page.getByLabel('Session name')).toHaveValue('Leg day');
  await discard(page);
});

/** A finished session the server will refuse for its burn, put on the phone as if it had been finished there. */
async function seedRefusable(page: Page, id: string, name: string) {
  const day = logDayFor(new Date());
  const session = {
    id,
    name,
    day,
    startedAt: new Date().toISOString(),
    exercises: [
      {
        exercise: { id: '6b7c1f0e-3a52-4d55-9f0a-0d6a4f0f1c11', name: 'Back squat', kind: 'weighted' },
        sets: [{ weightKg: 80, reps: 5 }],
      },
    ],
    minutes: 40,
    hard: false,
    kcal: 9000,
  };
  await page.evaluate(
    (text) => localStorage.setItem('lifeos-gym-waiting', text),
    JSON.stringify({ v: 1, waiting: [{ session, refused: null }] }),
  );
}

const CHANGED_ELSEWHERE = "This session was changed or sent from another screen, so this change wasn't saved.";
const REFUSED = 'Calories burned must be from 0 to 5,000 kcal.';

test('a refused session is corrected from Today, and then sent', async ({ page }) => {
  await setProfile(page);
  const id = crypto.randomUUID();
  // A session in progress is left alone by all of this.
  await startWith(page, 'Bench press');
  await page.getByLabel('Session name').fill('Chest day');
  await seedRefusable(page, id, 'Leg day');
  await page.goto('/today');
  const status = page.getByRole('region', { name: 'Gym sessions' });
  await expect(status).toContainText('Leg day');
  await expect(status).toContainText(REFUSED);

  await status.getByRole('link', { name: 'Fix Leg day' }).click();
  await expect(page).toHaveURL(new RegExp(`/gym\\?fix=${id}$`));
  await expect(page.getByLabel('Session name')).toHaveValue('Leg day');
  await expect(page.getByText(REFUSED)).toBeVisible();
  await expect(page.getByLabel('Burnt (kcal)')).toHaveValue('9000');
  await page.getByLabel('Burnt (kcal)').fill('');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // Sent, so its address opens what the screen normally shows.
  await page.goto(`/gym?fix=${id}`);
  await expect(page.getByLabel('Session name')).toHaveValue('Chest day');
  await discard(page);

  await page.goto('/today');
  await expect(status).toHaveCount(0);
  await expect(row(page, 'Leg day')).toHaveCount(1);
  await expect(row(page, 'Leg day')).toContainText('40 min');
  await deleteSession(page, 'Leg day');
  await expect(row(page, 'Leg day')).toHaveCount(0);
});

test('a refused session is deleted only after asking, and a correction that came too late says so', async ({ page, context }) => {
  await setProfile(page);
  const id = crypto.randomUUID();
  await seedRefusable(page, id, 'Leg day');
  await page.goto('/today');
  await expect(page.getByText(REFUSED)).toBeVisible();

  // Open twice: the other one sends it first.
  await page.goto(`/gym?fix=${id}`);
  await weight(page, 'Back squat', 1).fill('95');
  const other = await context.newPage();
  await other.goto(`/gym?fix=${id}`);
  await other.getByLabel('Burnt (kcal)').fill('300');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(other.getByText('Saved', { exact: true })).toBeVisible();
  await other.close();
  // What was being typed is still there, and the save does not pretend to have worked.
  await expect(weight(page, 'Back squat', 1)).toHaveValue('95');
  await page.getByLabel('Burnt (kcal)').fill('');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(CHANGED_ELSEWHERE)).toBeVisible();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByText(CHANGED_ELSEWHERE)).toBeVisible();
  await expect(page).toHaveURL(/\/gym\?fix=/);
  await page.getByRole('link', { name: 'Open Today' }).click();
  await openSession(page, 'Leg day');
  await expect(weight(page, 'Back squat', 1)).toHaveValue('80');
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await deleteSession(page, 'Leg day');
  await expect(row(page, 'Leg day')).toHaveCount(0);

  await seedRefusable(page, crypto.randomUUID(), 'Wrong day');
  await page.goto('/today');
  await page.getByRole('link', { name: 'Fix Wrong day' }).click();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: 'Today’s entries' })).toBeVisible();
  await expect(page.getByText('Wrong day')).toHaveCount(0);
});

test('nothing can be changed while a save is on its way, and a failed one keeps what was typed', async ({ page }) => {
  test.slow(); // many page loads
  await setProfile(page);
  await page.clock.install();
  await startWith(page, 'Back squat');
  await page.getByLabel('Session name').fill('Leg day');
  await fillSet(page, 'Back squat');
  await finish(page, '40');
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await openSession(page, 'Leg day');
  const url = page.url();
  const kg = weight(page, 'Back squat', 1);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const failed = page.getByText("Couldn't do that right now. Try again in a moment.");

  // How each action's request is answered: at once, not at all, or when it is let go.
  let answer: 'now' | 'never' | 'held' = 'never';
  let letGo = () => {};
  await page.route('**/gym/**', async (route) => {
    if (route.request().method() !== 'POST' || answer === 'now') return route.continue();
    if (answer === 'never') return route.abort();
    await new Promise<void>((resolve) => (letGo = resolve));
    return route.continue();
  });
  /** Lets the held request through and waits for the page to have had its answer. */
  const answerLate = async () => {
    const response = page.waitForResponse((r) => r.request().method() === 'POST');
    letGo();
    await (await response).finished();
    await page.waitForTimeout(1000);
  };

  await kg.fill('90');
  await save.click();
  await expect(failed).toBeVisible();
  await expect(kg).toHaveValue('90');
  await kg.fill('92,5');

  answer = 'held';
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'Saving' })).toBeAttached();
  await expect(failed).toHaveCount(0);
  const tick = (await page.locator('main input[type="checkbox"]').boundingBox())!;
  await page.mouse.click(tick.x + tick.width / 2, tick.y + tick.height / 2);
  await kg.focus();
  await expect(kg).not.toBeFocused();
  await page.keyboard.type('1');

  // The limit passes. The late answer then leaves the page alone.
  await page.clock.fastForward('00:31');
  await expect(failed).toBeVisible();
  await expect(kg).toHaveValue('92,5');
  await expect(done(page, 'Back squat', 1)).toBeChecked();
  await kg.fill('95');
  await answerLate();
  expect(page.url()).toBe(url);
  await expect(kg).toHaveValue('95');
  await expect(kg).toBeEditable();

  answer = 'now';
  await save.click();
  await expect(page).toHaveURL(/\/today$/);
  await openSession(page, 'Leg day');
  await expect(kg).toHaveValue('95');

  // Nor does a late answer to a delete take the page away, and deleting again is safe.
  answer = 'held';
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Deleting' })).toBeAttached();
  await page.clock.fastForward('00:31');
  await expect(failed).toBeVisible();
  await answerLate();
  expect(page.url()).toBe(url);
  await expect(kg).toHaveValue('95');
  answer = 'now';
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: 'Today’s entries' })).toBeVisible();
  await expect(row(page, 'Leg day')).toHaveCount(0);

  // Its address says so.
  await page.goto(url);
  await expect(page.getByText('That session no longer exists.')).toBeVisible();
});

/** All exercises, searched, and that exercise's page: a link once it exists, a button for an unused starter. */
async function openExercisePage(page: Page, name: string) {
  await page.goto('/progress/exercises');
  await page.getByRole('searchbox', { name: 'Search exercises' }).fill(name);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/\?q=/);
  await page.getByRole('link', { name, exact: true }).or(page.getByRole('button', { name, exact: true })).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

const lastMonth = () => addDays(`${logDayFor(new Date()).slice(0, 7)}-01`, -10);

async function addEarlierBest(page: Page, kg: string, count: string) {
  const form = page.getByRole('form', { name: 'Add an earlier best' });
  await form.getByLabel('Weight (kg)').fill(kg);
  await form.getByLabel('Reps').fill(count);
  await form.getByLabel('Date').fill(lastMonth());
  await form.getByRole('button', { name: 'Add an earlier best' }).click();
}

const earlierBests = (page: Page) => page.getByRole('list', { name: 'Earlier bests' }).getByRole('listitem');

async function deleteEarlierBest(page: Page) {
  await page.getByRole('button', { name: /^Delete earlier best/ }).click();
  await expect(earlierBests(page)).toHaveCount(0);
}

test('an earlier best shows on Progress and is one to beat', async ({ page }) => {
  await setProfile(page);
  await page.goto('/progress');
  const strength = page.getByRole('region', { name: 'Strength' });
  await expect(strength).toContainText('Log a gym session and your bests show here.');
  await expect(strength.getByRole('link', { name: 'All exercises' })).toBeVisible();

  await strength.getByRole('link', { name: 'All exercises' }).click();
  await expect(page.getByRole('heading', { name: 'All exercises', level: 1 })).toBeVisible();
  await openExercisePage(page, 'Deadlift');
  const exercisePage = page.url();

  // Refused as a set would be, with what was typed kept.
  await addEarlierBest(page, '140', '1,5');
  await expect(page.getByText('Reps must be a whole number from 1 to 200.')).toBeVisible();
  await expect(page.getByLabel('Weight (kg)')).toHaveValue('140');
  await addEarlierBest(page, '140', '1');
  const bests = page.getByRole('region', { name: 'Bests', exact: true });
  await expect(earlierBests(page)).toHaveCount(1);
  await expect(bests).toContainText('140 kg');
  await expect(bests).toContainText('tested 1 rep max');

  await page.goto('/progress');
  await expect(strength.getByRole('link', { name: /^Deadlift/ })).toContainText('140 kg');

  await startWith(page, 'Deadlift');
  await page.getByLabel('Session name').fill('Pull day');
  await weight(page, 'Deadlift', 1).fill('145');
  await reps(page, 'Deadlift', 1).fill('1');
  await done(page, 'Deadlift', 1).check();
  await expect(page.getByText('New best')).toBeVisible();
  await expect(page.getByText(/^last:/)).toHaveCount(0);
  await finish(page, '20');

  await page.goto(exercisePage);
  await expect(bests).toContainText('145 kg');
  await page.getByRole('region', { name: 'Sessions' }).getByRole('link', { name: /145 kg x 1/ }).click();
  await expect(page.getByRole('heading', { name: 'Edit session', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today(\?|$)/);

  await page.goto(exercisePage);
  await deleteEarlierBest(page);
  await expect(bests).toContainText('No bests yet.');
  await page.goto('/progress');
  await expect(strength).toContainText('Log a gym session and your bests show here.');
});

test('a new name is added with its kind, and a renamed exercise keeps its history', async ({ page }) => {
  await setProfile(page);
  // Made here if no test before has, so the name is there to clash with.
  await openExercisePage(page, 'Bench press');

  await page.goto('/progress/exercises?q=Zercher%20squat');
  await page.getByRole('button', { name: 'Weighted', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Zercher squat', level: 1 })).toBeVisible();

  await openExercisePage(page, 'Deadlift');
  await addEarlierBest(page, '100', '5');
  // An estimate is always called one.
  await expect(page.getByRole('region', { name: 'Bests', exact: true })).toContainText('estimated 1 rep max');

  await page.getByText('Rename', { exact: true }).click();
  const rename = page.getByRole('form', { name: 'Rename' });
  await rename.getByLabel('Name').fill(' bench  PRESS ');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('You already have an exercise called Bench press.')).toBeVisible();

  await rename.getByLabel('Name').fill('Conventional deadlift');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Conventional deadlift', level: 1 })).toBeVisible();
  await expect(earlierBests(page)).toHaveCount(1);
  await expect(earlierBests(page)).toContainText('100 kg x 5');
  await deleteEarlierBest(page);
});

test('an exercise that is not there is not found', async ({ page }) => {
  await setProfile(page);
  for (const id of ['nonsense', '00000000-0000-4000-8000-000000000000']) {
    await page.goto(`/progress/exercises/${id}`);
    await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
  }
});

/** Adds a name of its own through All exercises, so no other test has history for it. */
async function addNamed(page: Page, name: string, kind: 'Weighted' | 'Bodyweight') {
  await page.goto(`/progress/exercises?q=${encodeURIComponent(name)}`);
  await page.getByRole('button', { name: kind, exact: true }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

test('a kind change that came too late says why', async ({ page, context }) => {
  await setProfile(page);
  await addNamed(page, 'Landmine press', 'Weighted');
  await page.getByText('Rename or change kind').click();
  const rename = page.getByRole('form', { name: 'Rename' });

  const elsewhere = await context.newPage();
  await elsewhere.goto(page.url());
  await addEarlierBest(elsewhere, '40', '5');
  await expect(earlierBests(elsewhere)).toHaveCount(1);

  await rename.getByLabel('Kind').selectOption('bodyweight');
  await rename.getByRole('button', { name: 'Save' }).click();
  const refusal = "This exercise has sets, so its kind can't change.";
  await expect(rename.getByRole('alert')).toHaveText(refusal);
  await expect(rename.getByLabel('Kind')).toHaveAccessibleDescription(refusal);
  await expect(rename.getByLabel('Kind')).toHaveAttribute('aria-invalid', 'true');

  await deleteEarlierBest(elsewhere);
  await elsewhere.close();
});

test('an estimated line says so, and leaves a tested point as lifted', async ({ page }) => {
  await setProfile(page);
  await addNamed(page, 'Paused bench press', 'Weighted');
  const exercisePage = page.url();
  for (const [url, kg, count] of [
    [`/gym?day=${yesterday()}`, '81,25', '1'],
    ['/gym', '70', '5'],
  ]) {
    await page.goto(url);
    await page.getByRole('button', { name: 'Start empty' }).click();
    await addExercise(page, 'Paused bench press');
    await page.getByLabel('Session name').fill('Pause day');
    await weight(page, 'Paused bench press', 1).fill(kg);
    await reps(page, 'Paused bench press', 1).fill(count);
    await done(page, 'Paused bench press', 1).check();
    await finish(page, '20');
  }

  await page.goto(exercisePage);
  await expect(page.getByRole('heading', { name: 'Estimated 1 rep max by session' })).toBeVisible();
  await expect(
    page.getByRole('img', { name: /^Paused bench press, estimated 1 rep max, from 81\.25 kg on .+ to 81\.50 kg on / }),
  ).toBeVisible();

  const sessions = page.getByRole('region', { name: 'Sessions' }).getByRole('link');
  for (const left of [1, 0]) {
    await sessions.first().click();
    await page.getByRole('button', { name: 'Delete session' }).click();
    await page.getByRole('button', { name: 'Delete for good' }).click();
    await expect(page).toHaveURL(/\/today(\?|$)/);
    await page.goto(exercisePage);
    await expect(sessions).toHaveCount(left);
  }
});

test('a bodyweight earlier best needs no added weight, and shows as reps', async ({ page }) => {
  await setProfile(page);
  await openExercisePage(page, 'Chin-up');
  const form = page.getByRole('form', { name: 'Add an earlier best' });
  await form.getByLabel('Reps').fill('7');
  await form.getByLabel('Date').fill(lastMonth());
  await form.getByRole('button', { name: 'Add an earlier best' }).click();
  await expect(earlierBests(page)).toContainText('7 reps');
  const bests = page.getByRole('region', { name: 'Bests', exact: true });
  await expect(bests).toContainText('7 reps');
  await expect(bests).toContainText('in one set');
  await deleteEarlierBest(page);
});
