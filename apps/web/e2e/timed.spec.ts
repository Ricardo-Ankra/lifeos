import { expect, test, type Page } from '@playwright/test';
import { addDays, logDayFor } from '../src/domain/dates';
import { entries, planned, planToday, saysDone } from './planned';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

const form = (page: Page) => page.getByRole('form', { name: 'Log a run or Hyrox' });
const times = (page: Page) => page.getByLabel('Times', { exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const shot = (page: Page, name: string) =>
  process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : null;

async function logRun(page: Page, distance: string, time: string, path = '/timed') {
  await page.goto(path);
  await form(page).getByLabel('Distance (km)').fill(distance);
  await form(page).getByLabel('Time', { exact: true }).pressSequentially(time);
  await save(page);
  await expect(page).toHaveURL(/\/timed\/[0-9a-f-]{36}$/);
}

/** Deletes the workout whose own screen is open. */
async function deleteOpen(page: Page) {
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today/);
}

test.beforeEach(async ({ page }) => {
  await setProfile(page);
});

test('a run is logged from Today, sets a new best, and counts as one workout', async ({ page }) => {
  const yesterday = addDays(logDayFor(new Date()), -1);
  await logRun(page, '5', '2600', `/timed?day=${yesterday}`);
  const first = page.url();

  await page.goto('/today');
  await page.getByRole('button', { name: 'Add workout' }).first().click();
  await page.getByRole('link', { name: 'Log a run or Hyrox' }).click();
  await form(page).getByLabel('Distance (km)').fill('8,2');
  // Digits only, as on a phone's number pad.
  await form(page).getByLabel('Time', { exact: true }).pressSequentially('4400');
  await expect(form(page).getByLabel('Time', { exact: true })).toHaveValue('44:00');
  await expect(page.getByText('Pace: 5:22 a km')).toBeVisible();
  await page.getByText('Fastest parts of this run').click();
  await form(page).getByLabel('Fastest 5 km').pressSequentially('2540');
  await shot(page, 'run-form');
  await save(page);

  await expect(page.getByRole('heading', { name: '8.2 km run' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'New best' })).toContainText('5 km run');
  await expect(times(page)).toContainText('Fastest 5 km');
  await shot(page, 'run-saved');
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(entries(page, '8.2 km run')).toHaveCount(1);
  await expect(entries(page, '8.2 km run')).toContainText('44 min');

  await page.goto('/progress');
  const panel = page.getByRole('region', { name: 'Runs and Hyrox' });
  await expect(panel.getByRole('listitem').filter({ hasText: '5 km' })).toContainText('25:40');
  await shot(page, 'progress');

  await panel.getByRole('link', { name: /5 km/ }).click();
  await expect(page.getByRole('heading', { name: 'Runs', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bests' })).toContainText('Longest run');
  await expect(page.getByRole('img', { name: /from 26:00 on .* to 25:40/ })).toBeVisible();
  await shot(page, 'runs');

  await page.goto('/today');
  await entries(page, '8.2 km run').getByRole('link').click();
  await deleteOpen(page);
  await expect(entries(page, '8.2 km run')).toHaveCount(0);
  await page.goto(first);
  await deleteOpen(page);
});

test('a Hyrox session keeps each weight apart, and can be changed', async ({ page }) => {
  await page.goto('/timed?kind=hyrox');
  await form(page).getByLabel(/Whole session/).fill('45');
  const row = (n: number) => form(page).getByRole('group', { name: `Time ${n}` });
  await row(1).getByLabel('Station').selectOption('Sled push');
  await expect(row(1).getByLabel('Metres')).toHaveValue('50');
  await row(1).getByLabel('Time', { exact: true }).pressSequentially('230');
  await save(page);
  // The weight was left out.
  await expect(row(1).getByRole('alert')).toContainText('Enter a weight');
  await row(1).getByLabel('Kg').fill('152');
  await expect(form(page).getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add another time' }).click();
  await row(2).getByLabel('Station').selectOption('Sled push');
  await row(2).getByLabel('Kg').fill('102');
  await row(2).getByLabel('Time', { exact: true }).pressSequentially('110');
  await shot(page, 'hyrox-form');
  await save(page);
  await expect(page.getByRole('heading', { name: 'Hyrox session' })).toBeVisible();
  await expect(times(page)).toContainText('50 m at 152 kg');
  const url = page.url();

  await page.getByRole('button', { name: 'Change' }).click();
  const edit = page.getByRole('form', { name: 'Change workout' });
  await edit.getByRole('group', { name: 'Time 1' }).getByLabel('Time', { exact: true }).fill('2:25');
  await save(page);
  await expect(times(page)).toContainText('2:25');

  await page.goto('/progress/times/sled-push');
  const bests = page.getByRole('region', { name: 'Bests' });
  await expect(bests.getByRole('listitem').filter({ hasText: '152 kg' })).toContainText('2:25');
  await expect(bests.getByRole('listitem').filter({ hasText: '102 kg' })).toContainText('1:10');

  // An earlier time joins the bests, and can be taken off again.
  const earlier = page.getByRole('form', { name: 'Add an earlier time' });
  await earlier.getByLabel('Kg').fill('152');
  await earlier.getByLabel('Time', { exact: true }).pressSequentially('205');
  await earlier.getByLabel('Date').fill('2025-06-01');
  await earlier.getByRole('button', { name: 'Add an earlier time' }).click();
  await expect(bests.getByRole('listitem').filter({ hasText: '152 kg' })).toContainText('2:05');
  await shot(page, 'station');
  await page.getByRole('button', { name: /Delete earlier time 2:05/ }).click();
  await expect(bests.getByRole('listitem').filter({ hasText: '152 kg' })).toContainText('2:25');

  // The next session starts from the last one.
  await page.goto('/timed?kind=hyrox');
  await row(1).getByLabel('Station').selectOption('Sled push');
  await expect(row(1).getByLabel('Kg')).toHaveValue('102');
  await page.goto(url);
  await deleteOpen(page);
});

test('a full sim takes its splits, and what is typed outlives a reload', async ({ page }) => {
  await page.goto('/timed?kind=sim');
  await form(page).getByLabel('Division').selectOption('Men Open');
  await form(page).getByLabel('Whole time').pressSequentially('12830');
  await page.getByText('Splits', { exact: true }).click();
  // Emptying a box does not fold the splits away.
  await form(page).getByLabel('Run 1').pressSequentially('4');
  await form(page).getByLabel('Run 1').fill('');
  await form(page).getByLabel('Run 1').pressSequentially('450');
  await form(page).getByLabel('Wall balls').pressSequentially('512');
  await page.reload();
  await expect(page.getByText(/Carried on from what you typed/)).toBeVisible();
  await expect(form(page).getByLabel('Whole time')).toHaveValue('1:28:30');
  await expect(form(page).getByLabel('Wall balls')).toHaveValue('5:12');
  await shot(page, 'sim-form');
  await save(page);
  await expect(page.getByRole('heading', { name: 'Hyrox sim' })).toBeVisible();
  await expect(times(page)).toContainText('100 reps at 6 kg');
  const url = page.url();
  // Nothing is left over once it is saved.
  await page.goto('/timed?kind=sim');
  await expect(form(page).getByLabel('Whole time')).toHaveValue('');

  await page.goto('/progress/times');
  await expect(page.getByRole('region', { name: 'Full sim' })).toContainText('1:28:30');
  await expect(page.getByRole('list', { name: 'Stations, no best yet' })).toContainText('Rowing');
  await shot(page, 'all-times');
  await page.goto(url);
  await deleteOpen(page);
});

test('a planned run is logged with its times, and is done', async ({ page }) => {
  const RUN = 'Running, about 6 min a km';
  await planToday(page, RUN, { minutes: '30' });
  await planned(page, RUN).getByRole('button', { name: `More for ${RUN}` }).click();
  await planned(page, RUN).getByRole('link', { name: 'Log with times' }).click();
  await form(page).getByLabel('Distance (km)').fill('5');
  await form(page).getByLabel('Time', { exact: true }).pressSequentially('2900');
  await save(page);
  await expect(page.getByRole('heading', { name: '5 km run' })).toBeVisible();
  await page.goto('/today');
  await expect(saysDone(page, RUN)).toBeVisible();
  await planned(page, RUN).getByRole('link').click();
  await deleteOpen(page);
  await planned(page, RUN).getByRole('button', { name: `More for ${RUN}` }).click();
  await planned(page, RUN).getByRole('button', { name: 'Remove' }).click();
  await expect(planned(page, RUN)).toHaveCount(0);
});

test('a cleared date is asked for, and does not break the screen', async ({ page }) => {
  await page.goto('/timed');
  await form(page).getByLabel('Distance (km)').fill('4');
  await form(page).getByLabel('Time', { exact: true }).pressSequentially('2400');
  await form(page).getByLabel('Day').fill('');
  await save(page);
  await expect(form(page).getByText('Choose the day.')).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Carried on from what you typed/)).toBeVisible();
  await expect(form(page).getByLabel('Day')).toHaveValue(logDayFor(new Date()));
  await page.getByRole('button', { name: 'Clear it' }).click();
  await expect(form(page).getByLabel('Distance (km)')).toHaveValue('');
});

test('a run whose answer is lost is put right by saving again, and is there once', async ({ page }) => {
  await page.goto('/timed');
  await form(page).getByLabel('Distance (km)').fill('6');
  await form(page).getByLabel('Time', { exact: true }).pressSequentially('3000');
  // It reaches the server, but the answer never comes back.
  await page.route('**/timed', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fetch();
    await route.abort();
  });
  await save(page);
  await expect(form(page).getByText(/Couldn't do that right now/)).toBeVisible();
  await page.unroute('**/timed');
  await form(page).getByLabel('Time', { exact: true }).fill('31:00');
  await save(page);
  await expect(times(page)).toContainText('31:00');
  await page.goto('/today');
  await expect(entries(page, '6 km run')).toHaveCount(1);
  await entries(page, '6 km run').getByRole('link').click();
  await deleteOpen(page);
});

test('a lost connection keeps what is typed, and saves once it is back', async ({ page, context }) => {
  await page.goto('/timed');
  await form(page).getByLabel('Distance (km)').fill('3');
  await form(page).getByLabel('Time', { exact: true }).pressSequentially('1800');
  await context.setOffline(true);
  await expect(page.getByText(/What you typed is kept on this phone/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await context.setOffline(false);
  await save(page);
  await expect(page.getByRole('heading', { name: '3 km run' })).toBeVisible();
  await deleteOpen(page);
});
