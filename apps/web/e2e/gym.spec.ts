import { expect, test, type Page } from '@playwright/test';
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
    const remove = page.getByRole('button', { name: 'Delete Chest day' });
    // The link loaded a whole page, and a tap before its script runs does nothing.
    await expect(async () => {
      if (!(await remove.isVisible())) await rows.first().getByRole('button', { name: /^Edit Chest day/ }).click();
      await expect(remove).toBeVisible({ timeout: 1000 });
    }).toPass();
    await remove.click();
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
