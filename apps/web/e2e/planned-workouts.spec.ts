import { expect, test, type Page } from '@playwright/test';
import { addDays, logDayFor } from '../src/domain/dates';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

const LEGS = 'Plan test legs';

const plannedPanel = (page: Page) => page.getByRole('region', { name: 'Planned workouts' });
const planned = (page: Page, name: string) => plannedPanel(page).getByRole('listitem').filter({ hasText: name });
const entries = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Today’s entries' }).getByRole('listitem').filter({ hasText: name });
const startLink = (page: Page, name: string) => planned(page, name).getByRole('link', { name: `Start ${name}` });
const markDone = (page: Page, name: string) => planned(page, name).getByRole('button', { name: `Mark done: ${name}` });
const markForm = (page: Page, name: string) => page.getByRole('form', { name: `Mark ${name} done` });
const saysDone = (page: Page, name: string) => planned(page, name).getByText('Done', { exact: true });
const undo = (page: Page, name: string) => planned(page, name).getByRole('button', { name: `Undo done for ${name}` });
const startList = (page: Page) => page.getByRole('heading', { name: 'Start a session', level: 1 });

/** Plans a workout for today through the Week tab, which opens on today whatever day it is, and goes to Today. */
async function planToday(page: Page, choice: string, { name, minutes }: { name?: string; minutes?: string } = {}) {
  await page.goto('/week');
  const workouts = page.getByRole('region', { name: 'Workouts' });
  await workouts.getByRole('button', { name: 'Add a workout' }).click();
  const form = page.getByRole('form', { name: 'Add a workout' });
  await form.getByRole('combobox', { name: 'Workout', exact: true }).selectOption({ label: choice });
  if (name) await form.getByLabel('Name').fill(name);
  if (minutes) await form.getByLabel('Minutes').fill(minutes);
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(workouts.getByRole('listitem').filter({ hasText: name ?? choice })).toHaveCount(1);
  await page.goto('/today');
  await expect(planned(page, name ?? choice)).toHaveCount(1);
}

/** Takes a workout not done off the plan again. */
async function removePlan(page: Page, name: string) {
  await planned(page, name).getByRole('button', { name: `More for ${name}` }).click();
  await planned(page, name).getByRole('button', { name: 'Remove' }).click();
  await expect(planned(page, name)).toHaveCount(0);
}

/** Ticks one set of Back squat, adding the exercise if the session has none yet. */
async function tickSet(page: Page) {
  const done = page.getByRole('checkbox', { name: 'Back squat set 1 done' });
  if ((await done.count()) === 0) {
    await page.getByRole('button', { name: 'Add exercise' }).click();
    await page.getByRole('button', { name: 'Back squat', exact: true }).click();
    await page.getByLabel('Back squat set 1 weight (kg)').fill('80');
    await page.getByLabel('Back squat set 1 reps').fill('5');
  }
  await done.check();
}

async function saveSession(page: Page, minutes: string) {
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Minutes').fill(minutes);
  await page.getByRole('button', { name: 'Save session' }).click();
}

/** A finished session of that name, so there is a last time to start from. */
async function logSession(page: Page, name: string) {
  await page.goto('/gym');
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByLabel('Session name').fill(name);
  await tickSet(page);
  await saveSession(page, '40');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

/** Deletes the session whose own screen is open, and waits for Today. */
async function deleteOpenSession(page: Page) {
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/today$/);
}

async function deleteLogged(page: Page, name: string) {
  await entries(page, name).getByRole('link').click();
  await deleteOpenSession(page);
  await expect(entries(page, name)).toHaveCount(0);
}

async function discard(page: Page) {
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Discard session' }).click();
  await expect(startList(page)).toBeVisible();
}

async function deleteEntry(page: Page, name: string) {
  await entries(page, name).getByRole('button', { name: new RegExp(`^Edit ${name}`) }).click();
  await entries(page, name).getByRole('button', { name: `Delete ${name}` }).click();
  await expect(entries(page, name)).toHaveCount(0);
}

/** What this phone holds of a session in progress. */
const draftOnPhone = (page: Page) => page.evaluate(() => localStorage.getItem('lifeos-gym-draft'));

test('a planned session is started, finished and ticked off', async ({ page }) => {
  test.slow(); // many page loads and saves
  await setProfile(page);
  await logSession(page, LEGS);
  await planToday(page, LEGS);
  await expect(planned(page, LEGS)).toContainText(/40 min · about [\d,]+ kcal/);

  // Every title the session screen puts up, so a list that only flashes by is seen too.
  await page.addInitScript(() => {
    const titles: string[] = [];
    Object.assign(window, { titles });
    new MutationObserver(() => {
      const title = document.querySelector('h1')?.textContent;
      if (title && titles.at(-1) !== title) titles.push(title);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await startLink(page, LEGS).click();
  const name = page.getByLabel('Session name');
  await expect(name).toHaveValue(LEGS);
  await expect(page).toHaveURL(/\/gym$/);
  await expect(page.getByLabel('Back squat set 1 weight (kg)')).toHaveValue('80');
  await expect(page.getByRole('checkbox', { name: 'Back squat set 1 done' })).not.toBeChecked();
  expect(await page.evaluate(() => (window as unknown as { titles: string[] }).titles)).toEqual(['Gym session']);

  await tickSet(page);
  await page.reload();
  await expect(name).toHaveValue(LEGS);
  await expect(page.getByRole('checkbox', { name: 'Back squat set 1 done' })).toBeChecked();

  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(planned(page, LEGS).getByText('In progress', { exact: true })).toBeVisible();
  await expect(planned(page, LEGS).getByRole('button')).toHaveCount(0);
  await expect(planned(page, LEGS).getByRole('link')).toHaveCount(0);

  await page.goto('/gym');
  await name.fill('Heavy day');
  await saveSession(page, '35');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(saysDone(page, LEGS)).toBeVisible();
  await expect(planned(page, LEGS)).toContainText('35 min');
  await expect(planned(page, LEGS).getByRole('button')).toHaveCount(0);
  await planned(page, LEGS).getByRole('link', { name: `Open ${LEGS}` }).click();
  await expect(page.getByRole('heading', { name: 'Edit session', level: 1 })).toBeVisible();
  await expect(name).toHaveValue('Heavy day');

  await deleteOpenSession(page);
  await expect(startLink(page, LEGS)).toBeVisible();
  await expect(saysDone(page, LEGS)).toHaveCount(0);
  await removePlan(page, LEGS);
  await deleteLogged(page, LEGS);
});

test('a started session that was discarded does not come back', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'New gym session', { name: LEGS, minutes: '60' });
  await startLink(page, LEGS).click();
  // No session of that name yet, so it is empty, with the name filled in.
  await expect(page.getByLabel('Session name')).toHaveValue(LEGS);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await discard(page);

  await page.reload();
  await expect(startList(page)).toBeVisible();
  await page.goBack();
  await expect(startLink(page, LEGS)).toBeVisible();
  await page.goForward();
  await expect(startList(page)).toBeVisible();
  await expect(page).toHaveURL(/\/gym$/);
  expect(await draftOnPhone(page)).toBeNull();

  await page.goto('/today');
  await expect(startLink(page, LEGS)).toBeVisible();
  await removePlan(page, LEGS);
});

test('a session finished without a reload is not started again by one', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'New gym session', { name: LEGS, minutes: '60' });
  await startLink(page, LEGS).click();
  await tickSet(page);
  // Once sent, the page is refreshed. That is when Next would put back an address it had kept, with the plan in it.
  const refreshed = page.waitForResponse(
    (response) => response.request().headers().rsc === '1' && new URL(response.url()).pathname === '/gym',
  );
  await saveSession(page, '35');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await (await refreshed).finished();
  await expect(page).toHaveURL(/\/gym$/);

  await page.reload();
  await expect(startList(page)).toBeVisible();
  await expect(page).toHaveURL(/\/gym$/);
  expect(await draftOnPhone(page)).toBeNull();

  await page.goto('/today');
  await expect(saysDone(page, LEGS)).toBeVisible();
  await deleteLogged(page, LEGS);
  await removePlan(page, LEGS);
});

test('the address of a plan whose session waits to be sent starts nothing', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'New gym session', { name: LEGS, minutes: '60' });
  const address = await startLink(page, LEGS).getAttribute('href');
  expect(address).toMatch(/^\/gym\?plan=/);
  await startLink(page, LEGS).click();
  await tickSet(page);
  // Nothing gets through, though the phone counts as connected.
  const isPage = (url: URL) => ['/gym', '/today'].includes(url.pathname);
  await page.route(isPage, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await saveSession(page, '35');
  await expect(page.getByText('Waiting to send', { exact: true })).toBeVisible();

  await page.goto(address!);
  await expect(startList(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start empty' })).toBeVisible();
  await expect(page).toHaveURL(/\/gym$/);
  expect(await draftOnPhone(page)).toBeNull();

  await page.goto('/today');
  await expect(planned(page, LEGS).getByText('Waiting to send', { exact: true })).toBeVisible();
  await expect(planned(page, LEGS).getByRole('button')).toHaveCount(0);
  await expect(planned(page, LEGS).getByRole('link')).toHaveCount(0);

  await page.unroute(isPage);
  await page.reload();
  await expect(saysDone(page, LEGS)).toBeVisible();
  await deleteLogged(page, LEGS);
  await removePlan(page, LEGS);
});

test('another session in progress has to be finished first', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'New gym session', { name: LEGS, minutes: '60' });
  await page.goto('/gym');
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByLabel('Session name').fill('Chest day');

  await page.goto('/today');
  // Only its own session puts a row in progress.
  await startLink(page, LEGS).click();
  await expect(page.getByText('Finish or discard Chest day first.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Continue' })).toBeVisible();
  await expect(page).toHaveURL(/\/gym$/);
  await page.reload();
  await expect(page.getByLabel('Session name')).toHaveValue('Chest day');

  await page.goto('/today');
  await expect(startLink(page, LEGS)).toBeVisible();
  await page.goto('/gym');
  await discard(page);
  await page.goto('/today');
  await removePlan(page, LEGS);
});

test('a workout is marked done with its own figures, and undone', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'HIIT', { minutes: '30' });
  await markDone(page, 'HIIT').click();
  const form = markForm(page, 'HIIT');
  await expect(form).toBeFocused();
  await expect(form.getByLabel('Minutes')).toHaveValue('30');
  await expect(form.getByLabel('Burnt (kcal)')).toHaveValue('');
  await expect(form.getByLabel('Burnt (kcal)')).toHaveAttribute('placeholder', /^about \d+$/);

  await form.getByLabel('Minutes').fill('0');
  await form.getByRole('button', { name: 'Mark done' }).click();
  await expect(form.getByRole('alert')).toHaveText('Duration must be from 1 to 1,440 minutes.');
  await form.getByLabel('Minutes').fill('45');
  await form.getByRole('button', { name: 'Mark done' }).click();

  await expect(saysDone(page, 'HIIT')).toBeVisible();
  await expect(planned(page, 'HIIT')).toContainText(/45 min · about [\d,]+ kcal/);
  await expect(entries(page, 'HIIT')).toHaveCount(1);
  await expect(entries(page, 'HIIT')).toContainText('45 min');

  // A tap opens the workout itself, in the row's place.
  await planned(page, 'HIIT').getByRole('button', { name: 'Open HIIT' }).click();
  const edit = plannedPanel(page).getByRole('form', { name: 'Edit HIIT' });
  await expect(edit.getByLabel('Minutes')).toHaveValue('45');
  await edit.getByLabel('Minutes').fill('50');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(planned(page, 'HIIT')).toContainText('50 min');

  await undo(page, 'HIIT').click();
  await expect(markDone(page, 'HIIT')).toBeVisible();
  await expect(planned(page, 'HIIT')).toContainText('30 min');
  await expect(entries(page, 'HIIT')).toHaveCount(0);
  await removePlan(page, 'HIIT');
});

const isToday = (url: URL) => url.pathname === '/today';
const waitingChanges = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('lifeos-offline-queue') ?? '[]').length);

/** Marks HIIT done so that the server has it and the phone never hears so, however often it is sent again. */
async function loseTheAnswer(page: Page) {
  let sent = 0;
  await page.route(isToday, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST' || !request.postData()?.includes('"workoutId"')) return route.continue();
    if (++sent === 1) await route.fetch();
    return route.abort();
  });
  await markDone(page, 'HIIT').click();
  await markForm(page, 'HIIT').getByRole('button', { name: 'Mark done' }).click();
  await expect(planned(page, 'HIIT').getByText('waiting to sync')).toBeVisible();
  await expect(planned(page, 'HIIT').getByRole('button')).toHaveCount(0);
  await page.reload();
  await expect(saysDone(page, 'HIIT')).toBeVisible();
  expect(await waitingChanges(page)).toBe(1);
}

/** The plan is open again and nothing waits, nor marks it done once more when everything gets through again. */
async function expectNotDoneAgain(page: Page) {
  await expect(markDone(page, 'HIIT')).toBeVisible();
  expect(await waitingChanges(page)).toBe(0);
  await page.unroute(isToday);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(markDone(page, 'HIIT')).toBeVisible();
  await expect(entries(page, 'HIIT')).toHaveCount(0);
}

test('Undo and Delete hold when the answer to Mark done was lost', async ({ page }) => {
  test.slow(); // three rounds of the same
  await setProfile(page);
  await planToday(page, 'HIIT', { minutes: '30' });
  await loseTheAnswer(page);
  await undo(page, 'HIIT').click();
  await expectNotDoneAgain(page);

  await loseTheAnswer(page);
  await deleteEntry(page, 'HIIT');
  await expectNotDoneAgain(page);

  await loseTheAnswer(page);
  await planned(page, 'HIIT').getByRole('button', { name: 'Open HIIT' }).click();
  await planned(page, 'HIIT').getByRole('button', { name: 'Delete HIIT' }).click();
  await expectNotDoneAgain(page);
  await removePlan(page, 'HIIT');
});

test('a row takes nothing else while a change of it is on its way, and says what works offline', async ({
  page,
  context,
}) => {
  await setProfile(page);
  await planToday(page, 'HIIT', { minutes: '30' });
  await context.setOffline(true);
  await expect(plannedPanel(page).getByRole('status')).toHaveText("You're offline. Start, Mark done and Skip still work.");
  await context.setOffline(false);
  await expect(plannedPanel(page).getByRole('status')).toHaveCount(0);

  let letThrough = () => {};
  await page.route(isToday, async (route) => {
    if (route.request().method() === 'POST') await new Promise<void>((resolve) => (letThrough = resolve));
    await route.continue();
  });
  await markDone(page, 'HIIT').click();
  await markForm(page, 'HIIT').getByRole('button', { name: 'Mark done' }).click();
  await expect(markForm(page, 'HIIT').getByRole('button', { name: 'Saving' })).toBeDisabled();
  await expect(markForm(page, 'HIIT').getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await expect(planned(page, 'HIIT').getByRole('button', { name: 'More for HIIT' })).toBeDisabled();
  letThrough();
  await undo(page, 'HIIT').click();
  await expect(planned(page, 'HIIT').getByRole('button', { name: 'Undoing' })).toBeDisabled();
  letThrough();
  await expect(markDone(page, 'HIIT')).toBeVisible();
  await page.unroute(isToday);
  await removePlan(page, 'HIIT');
});

test('a page drawn on an earlier day offers Log and not Start', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'New gym session', { name: LEGS, minutes: '60' });
  const drawnOn = logDayFor(new Date());
  // The server still draws today's page, and by the phone's clock that is yesterday's.
  await page.clock.setFixedTime(new Date(Date.now() + 24 * 3_600_000));
  await page.goto('/today');
  await expect(planned(page, LEGS).getByText('Not done', { exact: true })).toBeVisible();
  await expect(startLink(page, LEGS)).toHaveCount(0);
  await expect(planned(page, LEGS).getByRole('link', { name: `Log ${LEGS}` })).toHaveAttribute(
    'href',
    new RegExp(`^/gym\\?day=${drawnOn}&plan=`),
  );
  await planned(page, LEGS).getByRole('button', { name: `More for ${LEGS}` }).click();
  await planned(page, LEGS).getByRole('button', { name: 'Change' }).click();
  await expect(planned(page, LEGS).getByLabel('Day', { exact: true })).toHaveAttribute('min', addDays(drawnOn, 1));

  await page.clock.setFixedTime(new Date());
  await page.goto('/today');
  await expect(startLink(page, LEGS)).toBeVisible();
  await removePlan(page, LEGS);
});

test('a workout logged from Add workout ticks off its plan, and Undo keeps it', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'HIIT', { minutes: '30' });
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  const add = page.getByRole('form', { name: 'Add workout' });
  await add.getByRole('combobox', { name: 'Activity' }).selectOption({ label: 'HIIT' });
  await add.getByLabel('Minutes').fill('40');
  await add.getByRole('button', { name: 'Add workout' }).click();
  await expect(saysDone(page, 'HIIT')).toBeVisible();
  await expect(planned(page, 'HIIT')).toContainText('40 min');

  await undo(page, 'HIIT').click();
  await expect(markDone(page, 'HIIT')).toBeVisible();
  await expect(entries(page, 'HIIT')).toHaveCount(1);
  await expect(entries(page, 'HIIT')).toContainText('40 min');
  await deleteEntry(page, 'HIIT');
  await removePlan(page, 'HIIT');
});

test('a planned session is marked done without sets', async ({ page }) => {
  await setProfile(page);
  await planToday(page, 'New gym session', { name: 'Legs', minutes: '60' });
  await planned(page, 'Legs').getByRole('button', { name: 'More for Legs' }).click();
  await planned(page, 'Legs').getByRole('button', { name: 'Mark done without sets' }).click();
  await expect(markForm(page, 'Legs').getByLabel('Minutes')).toHaveValue('60');
  await markForm(page, 'Legs').getByRole('button', { name: 'Mark done' }).click();
  await expect(saysDone(page, 'Legs')).toBeVisible();
  await expect(planned(page, 'Legs').getByRole('link')).toHaveCount(0);

  await entries(page, 'Legs').getByRole('button', { name: /^Edit Legs/ }).click();
  const edit = entries(page, 'Legs').getByRole('form', { name: 'Edit Legs' });
  await expect(edit.getByRole('combobox', { name: 'Activity' })).toHaveValue('weights');
  await expect(edit.getByLabel('Minutes')).toHaveValue('60');
  // Deleting the workout puts the plan back.
  await entries(page, 'Legs').getByRole('button', { name: 'Delete Legs' }).click();
  await expect(startLink(page, 'Legs')).toBeVisible();
  await removePlan(page, 'Legs');
});

test('Progress counts a planned workout only once it is done', async ({ page }) => {
  await setProfile(page);
  const count = async () => {
    await page.goto('/progress');
    const text = await page.getByRole('region', { name: 'Consistency' }).getByText(/workouts? this week/).innerText();
    return Number(/^\d+/.exec(text)?.[0]);
  };
  const before = await count();
  await planToday(page, 'HIIT', { minutes: '30' });
  expect(await count()).toBe(before);
  await page.goto('/today');
  await markDone(page, 'HIIT').click();
  await markForm(page, 'HIIT').getByRole('button', { name: 'Mark done' }).click();
  await expect(saysDone(page, 'HIIT')).toBeVisible();
  expect(await count()).toBe(before + 1);

  await page.goto('/today');
  await undo(page, 'HIIT').click();
  await expect(markDone(page, 'HIIT')).toBeVisible();
  await removePlan(page, 'HIIT');
});
