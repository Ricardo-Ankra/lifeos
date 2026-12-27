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
