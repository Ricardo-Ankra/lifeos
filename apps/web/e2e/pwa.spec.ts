import { expect, test, type Locator, type Page } from '@playwright/test';
import { shopSeedDay } from '../src/db/e2e-seed';
import { addDays, logDayFor } from '../src/domain/dates';
import { PWA_STORAGE_STATE } from './test-owner';
import {
  deleteEntry,
  entries,
  markDone,
  markForm,
  planned,
  planToday,
  removePlan,
  saysDone,
  startLink,
  undo,
} from './planned';
import { setProfile } from './profile';

test.use({ storageState: PWA_STORAGE_STATE });

const SAVED_NOTE = 'Showing what was last loaded. Anything logged since then is not in it yet.';

test('serves an installable manifest', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);
  const manifest = await res.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/today');
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
});

test('Today, Week and Progress show their last-loaded content offline, other screens show the offline page', async ({
  page,
  context,
}) => {
  await setProfile(page);
  await page.goto('/today');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load was not controlled by the worker, so load both screens again to cache them.
  await page.reload();
  await expect(page.locator('dt:has-text("Eaten")')).toBeVisible();
  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();

  await context.setOffline(true);

  await page.goto('/today');
  await expect(page.locator('dt:has-text("Eaten")')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Balance' }).getByText(/kcal deficit today$/)).toBeVisible();
  await expect(page.getByText(SAVED_NOTE)).toBeVisible();
  const latest = page.getByRole('button', { name: 'Show the latest' });
  await expect(latest).toHaveCount(0);
  await context.setOffline(false);
  await expect(latest).toBeVisible();
  await context.setOffline(true);

  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'You’re offline.' })).toBeVisible();
  await expect(
    page.getByText(
      'Today, Week and Progress show what was last loaded, and you can still log a gym session. Other changes need a connection.',
    ),
  ).toBeVisible();
});

test('Week loads offline after one online visit, and its Add buttons are disabled', async ({ page, context }) => {
  await setProfile(page);
  // The Add buttons show because e2e-prepare seeds one meal for this run.
  await page.goto('/week');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load was not controlled by the worker, so load it again to cache it.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Week', level: 1 })).toBeVisible();

  await context.setOffline(true);
  await page.goto('/week');
  await expect(page.getByRole('heading', { name: 'Week', level: 1 })).toBeVisible();
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  for (const name of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
    await expect(page.getByRole('button', { name: `Add to ${name}` })).toBeDisabled();
  }
});

test('every day of a loaded week reads offline', async ({ page, context }) => {
  await setProfile(page);
  await page.goto('/week');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load was not controlled by the worker, so load it again to cache it.
  await page.reload();
  const days = page.getByRole('navigation', { name: 'Days' }).getByRole('link');
  await expect(days).toHaveCount(7);

  await context.setOffline(true);
  // The offline note shows once the page is running, so the tap below is handled in the page.
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  // Today is open; tap a day that is not.
  const openIndex = await days.evaluateAll((links) => links.findIndex((a) => a.getAttribute('aria-current') === 'date'));
  const other = days.nth(openIndex === 0 ? 1 : 0);
  const name = ((await other.getAttribute('aria-label')) ?? '').split(',')[0];
  expect(name).toMatch(/^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+$/);
  await other.click();

  const showsDay = async () => {
    await expect(page.getByRole('heading', { name: 'You’re offline.' })).toHaveCount(0);
    await expect(other).toHaveAttribute('aria-current', 'date');
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
    for (const slot of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
      await expect(page.getByRole('region', { name: slot })).toBeVisible();
    }
  };
  await showsDay();
  await expect(page).toHaveURL(/[?&]day=\d{4}-\d{2}-\d{2}$/);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);

  // Loading that address again offline still shows the day, from the saved week.
  await page.reload();
  await showsDay();
  await context.setOffline(false);
});

/** Opens `path`, then loads it again once the worker controls the page, so the worker saves it. */
async function loadForOffline(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
}

// e2e-prepare seeds "Overnight oats" (240 g rolled oats, 60 g steel cut oats) as a breakfast
// this week, so the Shop tab lists rolled oats. The tests below run in order and share it.
const oatsLine = (page: Page) => page.getByRole('listitem', { name: 'Rolled oats', exact: true });

test('the Shop tab reads offline', async ({ page, context }) => {
  await setProfile(page);
  await loadForOffline(page, '/shop');
  await expect(oatsLine(page)).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Shop', level: 1 })).toBeVisible();
  await expect(oatsLine(page)).toContainText('120 g');
  await context.setOffline(false);
});

test('a tick made offline syncs', async ({ page, context }) => {
  await setProfile(page);
  await loadForOffline(page, '/shop');
  const line = oatsLine(page);
  const bought = line.getByRole('checkbox', { name: 'Bought rolled oats' });
  await expect(bought).not.toBeChecked();

  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await expect(bought).toBeEnabled();
  await bought.check();
  await expect(line.getByText('waiting to sync')).toBeVisible();
  await expect(bought).toBeChecked();

  // The queue outlives a reload: the saved page still shows the tick waiting.
  await page.reload();
  await expect(line.getByText('waiting to sync')).toBeVisible();
  await expect(bought).toBeChecked();

  await context.setOffline(false);
  await expect(line.getByText('waiting to sync')).toHaveCount(0);
  await expect(bought).toBeChecked();
  await page.reload();
  await expect(bought).toBeChecked();
  await expect(line.getByText('waiting to sync')).toHaveCount(0);
});

// The brief asks for Today's seeded breakfast. No meal is seeded on today's date (a today-dated
// seed would change the totals today.spec checks), so this confirms the seeded breakfast on
// the Week tab instead, through the same queue. The seed lands on this week's Monday, or on
// Tuesday when today is Monday; a meal can only be confirmed once its day has come, so the
// test is skipped on a Monday, when the seed is still ahead.
test('a confirm made offline syncs', async ({ page, context }) => {
  const seedDay = shopSeedDay(new Date());
  test.skip(seedDay > logDayFor(new Date()), 'The seeded breakfast is tomorrow, so it cannot be confirmed yet.');
  await setProfile(page);
  await loadForOffline(page, `/week?day=${seedDay}`);
  const breakfast = page.getByRole('region', { name: 'Breakfast' });
  const row = breakfast.getByRole('button', { name: /Overnight oats/ });
  await expect(row).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText("You're offline. This needs a connection.")).toBeVisible();
  await row.click();
  const confirm = breakfast.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(breakfast.getByText('waiting to sync').first()).toBeVisible();
  await expect(confirm).toBeDisabled();

  await context.setOffline(false);
  await expect(breakfast.getByText('waiting to sync')).toHaveCount(0);
  await expect(row).toContainText('Logged');
  await page.reload();
  await expect(breakfast.getByRole('button', { name: /Overnight oats/ })).toContainText('Logged');
});

const gymStatus = (page: Page) => page.getByRole('region', { name: 'Gym sessions' });
const entryRow = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

/** Also waits for the copy, which the worker saves after the page has opened, once it has every script. */
async function loadGymForOffline(page: Page) {
  await page.goto('/gym');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The worker saved a copy when it was installed. Without that one, the wait below is for the copy of this load.
  await page.evaluate(async () => {
    for (const name of await caches.keys()) await (await caches.open(name)).delete('/gym');
  });
  await page.reload();
  await expect.poll(() => page.evaluate(async () => (await caches.match('/gym')) !== undefined)).toBe(true);
}

/** From Today to the session screen, the way the owner gets there. */
async function openGym(page: Page) {
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add workout', expanded: false }).click();
  await page.getByRole('link', { name: 'Start a gym session' }).click();
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();
}

/** An empty session with one ticked set of 100 kg x 5, in an exercise LifeOS does not know. */
async function logSet(page: Page, session: string, exercise: string) {
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByLabel('Session name').fill(session);
  await page.getByRole('button', { name: 'Add exercise' }).click();
  await page.getByRole('searchbox', { name: 'Find an exercise' }).fill(exercise);
  await page.getByRole('button', { name: 'Weighted', exact: true }).click();
  await page.getByLabel(`${exercise} set 1 weight (kg)`).fill('100');
  await page.getByLabel(`${exercise} set 1 reps`).fill('5');
  await page.getByRole('checkbox', { name: `${exercise} set 1 done` }).check();
}

/** Finishes the session on the screen, without a connection. */
async function finishOffline(page: Page) {
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Minutes').fill('40');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Waiting to send', { exact: true })).toBeVisible();
}

/** Deletes a sent session from its row on Today, which must be the only one of that name. */
async function deleteSession(page: Page, row: Locator) {
  await expect(row).toHaveCount(1);
  await row.getByRole('link').click();
  await page.getByRole('button', { name: 'Delete session' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  // The day it was saved on: today at the plain address, or an earlier one.
  await expect(page).toHaveURL(/\/today(\?day=[\d-]+)?$/);
  await expect(row).toHaveCount(0);
}

test('a gym session is logged offline, counts as history, and is sent once there is a connection', async ({
  page,
  context,
}) => {
  test.slow(); // many page loads
  await setProfile(page);
  await loadGymForOffline(page);
  await page.goto('/today');
  await expect(page.locator('dt:has-text("Eaten")')).toBeVisible();

  await context.setOffline(true);
  await openGym(page);
  await logSet(page, 'Offline legs', 'Hack squat');
  await finishOffline(page);
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(gymStatus(page)).toContainText('Offline legs · Waiting to send');
  await page.reload();
  await expect(gymStatus(page)).toContainText('Offline legs · Waiting to send');

  await openGym(page);
  await page.getByRole('button', { name: /^Offline legs/ }).click();
  await expect(page.getByText('last: 100 kg x 5')).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Discard session' }).click();
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();

  // An earlier day needs a connection, so it is never answered with today's screen.
  await page.goto(`/gym?day=${addDays(logDayFor(new Date()), -1)}`);
  await expect(page.getByRole('heading', { name: 'You’re offline.' })).toBeVisible();

  await page.goto('/today');
  await expect(gymStatus(page)).toContainText('Waiting to send');
  await context.setOffline(false);
  await expect(gymStatus(page)).toHaveCount(0);
  await expect(entryRow(page, 'Offline legs')).toHaveCount(1);
  await page.reload();
  await deleteSession(page, entryRow(page, 'Offline legs'));
});

test('a gym session in progress outlives closing the app offline, and its summary fills in once sent', async ({
  page,
  context,
}) => {
  test.slow(); // many page loads
  await setProfile(page);
  await loadGymForOffline(page);
  await page.goto('/today');
  await context.setOffline(true);
  await openGym(page);
  await logSet(page, 'Offline push', 'Landmine press');

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/today');
  await gymStatus(reopened).getByRole('link', { name: 'Continue' }).click();
  await expect(reopened.getByLabel('Session name')).toHaveValue('Offline push');
  await expect(reopened.getByLabel('Landmine press set 1 weight (kg)')).toHaveValue('100');
  await expect(reopened.getByRole('checkbox', { name: 'Landmine press set 1 done' })).toBeChecked();

  await finishOffline(reopened);
  await expect(reopened.getByText('worked out once sent')).toBeVisible();
  await context.setOffline(false);
  await expect(reopened.getByText('Saved', { exact: true })).toBeVisible();
  await expect(reopened.getByText(/^[\d,]+ kcal, estimated$/)).toBeVisible();
  await reopened.getByRole('link', { name: 'Back to Today' }).click();
  await deleteSession(reopened, entryRow(reopened, 'Offline push'));
});

test('a gym session finished offline is sent when the app is opened again with a connection', async ({ page, context }) => {
  await setProfile(page);
  await loadGymForOffline(page);
  await context.setOffline(true);
  await page.goto('/gym');
  await logSet(page, 'Offline pull', 'Meadows row');
  await finishOffline(page);
  await page.close();

  await context.setOffline(false);
  const reopened = await context.newPage();
  await reopened.goto('/today');
  await expect(entryRow(reopened, 'Offline pull')).toHaveCount(1);
  await expect(gymStatus(reopened)).toHaveCount(0);
  await reopened.reload();
  await deleteSession(reopened, entryRow(reopened, 'Offline pull'));
});

test('a refused gym session opens to be fixed offline', async ({ page, context }) => {
  await setProfile(page);
  await loadGymForOffline(page);
  await context.setOffline(true);
  await page.goto('/gym');
  await logSet(page, 'Offline arms', 'Drag curl');
  await finishOffline(page);
  // The server's refusal, put on the phone as if it had come before the connection went.
  await page.evaluate(() => {
    const key = 'lifeos-gym-waiting';
    const kept = JSON.parse(localStorage.getItem(key)!);
    kept.waiting[0].refused = 'Refused for the test.';
    localStorage.setItem(key, JSON.stringify(kept));
  });

  await page.goto('/gym');
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('lifeos-gym-waiting')!).waiting[0].session.id);
  await page.goto(`/gym?fix=${id}`);
  await expect(page.getByRole('heading', { name: 'You’re offline.' })).toHaveCount(0);
  await expect(page.getByText('Refused for the test.')).toBeVisible();
  await expect(page.getByLabel('Session name')).toHaveValue('Offline arms');
});

const openAddWorkout = (page: Page) => page.getByRole('button', { name: 'Add workout', expanded: false }).click();

/** From here, page loads of Today reach the server only once the test lets them; everything else is as quick as ever. */
async function holdToday(page: Page) {
  let letThrough = () => {};
  const held = new Promise<void>((resolve) => (letThrough = resolve));
  await page.context().route(/\/today$/, async (route) => {
    await held;
    await route.continue();
  });
  return letThrough;
}

test('on weak signal Today opens from its saved copy, says so, and brings itself up to date unless it is in use', async ({
  page,
}) => {
  test.slow(); // the signal is slow on purpose
  await setProfile(page);
  await loadForOffline(page, '/today');
  const copyOfToday = () => page.evaluate(async () => (await (await caches.match('/today'))?.text()) ?? '');
  await expect.poll(copyOfToday).toContain('Eaten');
  const form = page.locator('#quick-workout');
  const log = async (name: string) => {
    await openAddWorkout(page);
    await form.getByLabel('Name').fill(name);
    await form.getByLabel('Minutes').fill('30');
    await form.getByLabel('Burnt (kcal)').fill('120');
    await form.getByRole('button', { name: 'Add workout', exact: true }).click();
    await expect(entryRow(page, name)).toHaveCount(1);
  };
  const note = page.getByText(SAVED_NOTE);

  // Logged after the copy was saved, so the copy does not have it.
  await log('Weak signal walk');
  expect(await copyOfToday()).not.toContain('Weak signal walk');
  let letThrough = await holdToday(page);
  await page.goto('/today');
  await expect(note).toBeVisible();
  await expect(entryRow(page, 'Weak signal walk')).toHaveCount(0);
  letThrough();
  await expect(entryRow(page, 'Weak signal walk')).toHaveCount(1);
  await expect(note).toHaveCount(0);
  expect(await copyOfToday()).toContain('Weak signal walk');
  await page.context().unrouteAll();

  // Once it is in use it waits to be asked, because a refresh that fails loads the whole page again.
  await log('Weak signal run');
  letThrough = await holdToday(page);
  await page.goto('/today');
  await expect(note).toBeVisible();
  await openAddWorkout(page);
  await form.getByLabel('Name').fill('Half typed');
  letThrough();
  await expect.poll(copyOfToday).toContain('Weak signal run');
  await page.waitForTimeout(500);
  await expect(note).toBeVisible();
  await expect(entryRow(page, 'Weak signal run')).toHaveCount(0);
  // Leaving within the app and coming back does not pass the old figures off as new ones.
  await page.getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { name: 'Progress', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(note.or(entryRow(page, 'Weak signal run')).first()).toBeVisible();
  if (await note.isVisible()) await page.getByRole('button', { name: 'Show the latest' }).click();
  await expect(entryRow(page, 'Weak signal run')).toHaveCount(1);
  await expect(note).toHaveCount(0);
  await page.context().unrouteAll();

  for (const name of ['Weak signal walk', 'Weak signal run']) {
    await entryRow(page, name).getByRole('button').click();
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await expect(entryRow(page, name)).toHaveCount(0);
  }
});

test('a saved copy from an earlier day adds to the day it is now, and is not refreshed while in use', async ({ page }) => {
  test.slow(); // the signal is slow on purpose
  await setProfile(page);
  await loadForOffline(page, '/today');
  await expect.poll(() => page.evaluate(async () => (await caches.match('/today')) !== undefined)).toBe(true);
  const tomorrow = new Date(Date.now() + 24 * 3_600_000);
  await page.clock.setFixedTime(tomorrow);
  const letThrough = await holdToday(page);
  await page.goto('/today');
  await expect(page.getByText(SAVED_NOTE)).toBeVisible();
  // Next also fetches the pages behind the links in view, which it marks as such.
  const refreshes: string[] = [];
  page.on('request', (r) => {
    const { rsc, ...headers } = r.headers();
    if (rsc === '1' && !headers['next-router-prefetch']) refreshes.push(r.url());
  });
  const comeBack = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

  await openAddWorkout(page);
  const form = page.locator('#quick-workout');
  await expect(form.locator('input[name="day"]')).toHaveValue(logDayFor(tomorrow));
  await form.getByLabel('Name').fill('Half typed');
  await comeBack(); // as from the camera
  await page.waitForTimeout(500);
  expect(refreshes).toEqual([]);
  await expect(form.getByLabel('Name')).toHaveValue('Half typed');

  letThrough();
  await page.getByRole('button', { name: 'Show the latest' }).click();
  await expect(page.getByText(SAVED_NOTE)).toHaveCount(0);
  await expect(form.getByLabel('Name')).toHaveValue('Half typed');
  await page.context().unrouteAll();
});

/** Loads Today for offline and waits until the copy the worker saved has `text` on it. */
async function loadTodayForOffline(page: Page, text: string) {
  await loadForOffline(page, '/today');
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.match('/today'))?.text()) ?? ''))
    .toContain(text);
}

const plannedChip = (page: Page, name: string, text: string) => planned(page, name).getByText(text, { exact: true });
const yesterday = () => addDays(logDayFor(new Date()), -1);

test('a planned session is started and finished offline, and ticks off its plan once sent', async ({ page, context }) => {
  test.slow(); // many page loads
  const LEGS = 'Offline plan legs';
  await setProfile(page);
  // Done before, but not today, so the planned one is today's only session of that name.
  await page.goto(`/gym?day=${yesterday()}`);
  await logSet(page, LEGS, 'Belt squat');
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByLabel('Minutes').fill('40');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await planToday(page, LEGS);
  await loadGymForOffline(page);
  await loadTodayForOffline(page, LEGS);

  await context.setOffline(true);
  await page.goto('/today');
  await startLink(page, LEGS).click();
  await expect(page.getByLabel('Session name')).toHaveValue(LEGS);
  await expect(page.getByText('last: 100 kg x 5')).toBeVisible();
  await expect(page.getByLabel('Belt squat set 1 weight (kg)')).toHaveValue('100');
  const set = page.getByRole('checkbox', { name: 'Belt squat set 1 done' });
  await expect(set).not.toBeChecked();
  await set.check();
  await finishOffline(page);
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(plannedChip(page, LEGS, 'Waiting to send')).toBeVisible();
  await expect(startLink(page, LEGS)).toHaveCount(0);

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/today');
  await expect(plannedChip(reopened, LEGS, 'Waiting to send')).toBeVisible();
  await expect(startLink(reopened, LEGS)).toHaveCount(0);

  await context.setOffline(false);
  await expect(saysDone(reopened, LEGS)).toBeVisible();
  // Only a session that says which plan it is from leaves no Undo. One matched to it by name would have it.
  await expect(undo(reopened, LEGS)).toHaveCount(0);
  await expect(entries(reopened, LEGS)).toHaveCount(1);
  await reopened.reload();
  await expect(saysDone(reopened, LEGS)).toBeVisible();
  await expect(undo(reopened, LEGS)).toHaveCount(0);
  await expect(entries(reopened, LEGS)).toHaveCount(1);

  await deleteSession(reopened, entries(reopened, LEGS));
  await removePlan(reopened, LEGS);
  await reopened.goto(`/today?day=${yesterday()}`);
  await deleteSession(reopened, entryRow(reopened, LEGS));
});

test('a planned session starts offline though the session screen was never opened', async ({ page, context }) => {
  const NAME = 'Offline plan push';
  await setProfile(page);
  await planToday(page, 'New gym session', { name: NAME, minutes: '60' });
  await loadTodayForOffline(page, NAME);

  await context.setOffline(true);
  await page.goto('/today');
  await startLink(page, NAME).click();
  await expect(page.getByLabel('Session name')).toHaveValue(NAME);
  // The plan was taken in, so loading the page again does not start another.
  await expect(page).toHaveURL(/\/gym$/);
  await page.goto('/today');
  await expect(plannedChip(page, NAME, 'In progress')).toBeVisible();
  await expect(startLink(page, NAME)).toHaveCount(0);

  // The session in progress is only on this phone, and goes with it.
  await page.evaluate(() => localStorage.removeItem('lifeos-gym-draft'));
  await context.setOffline(false);
  await page.goto('/today');
  await removePlan(page, NAME);
});

test('Start with a connection renews the one saved session screen', async ({ page }) => {
  const NAME = 'Online plan push';
  await setProfile(page);
  await planToday(page, 'New gym session', { name: NAME, minutes: '60' });
  await loadTodayForOffline(page, NAME);
  const savedGym = () =>
    page.evaluate(async () => {
      const cache = await caches.open((await caches.keys())[0]);
      const kept = (await cache.keys()).filter(({ url }) => new URL(url).pathname === '/gym');
      const texts = await Promise.all(kept.map(async (key) => (await cache.match(key))!.text()));
      return { addresses: kept.map(({ url }) => url.slice(location.origin.length)), text: texts.join() };
    });
  const installed = await savedGym();
  expect(installed.addresses).toEqual(['/gym']);

  await startLink(page, NAME).click();
  await expect(page.getByLabel('Session name')).toHaveValue(NAME);
  await expect.poll(async () => (await savedGym()).text !== installed.text).toBe(true);
  const renewed = await savedGym();
  expect(renewed.addresses).toEqual(['/gym']);
  // Two copies of one address could be kept apart, and the older one would then be the one shown.
  await page.reload();
  await expect.poll(async () => (await savedGym()).text !== renewed.text).toBe(true);
  expect((await savedGym()).addresses).toEqual(['/gym']);

  await page.evaluate(() => localStorage.removeItem('lifeos-gym-draft'));
  await page.goto('/today');
  await removePlan(page, NAME);
});

test('a planned workout is marked done offline, and counted once', async ({ page, context }) => {
  const NAME = 'Offline circuit';
  await setProfile(page);
  await planToday(page, 'HIIT', { name: NAME, minutes: '30' });
  await loadTodayForOffline(page, NAME);

  await context.setOffline(true);
  await page.goto('/today');
  await markDone(page, NAME).click();
  const form = markForm(page, NAME);
  await form.getByLabel('Minutes').fill('0');
  await form.getByRole('button', { name: 'Mark done' }).click();
  await expect(form.getByRole('alert')).toHaveText('Duration must be from 1 to 1,440 minutes.');
  await expect(plannedChip(page, NAME, 'waiting to sync')).toHaveCount(0);
  await form.getByLabel('Minutes').fill('45');
  await form.getByRole('button', { name: 'Mark done' }).click();
  await expect(plannedChip(page, NAME, 'waiting to sync')).toBeVisible();
  await expect(planned(page, NAME).getByRole('button')).toHaveCount(0);
  await page.reload();
  await expect(plannedChip(page, NAME, 'waiting to sync')).toBeVisible();
  await expect(planned(page, NAME).getByRole('button')).toHaveCount(0);

  await context.setOffline(false);
  await expect(saysDone(page, NAME)).toBeVisible();
  await expect(planned(page, NAME)).toContainText('45 min');
  await expect(entries(page, NAME)).toHaveCount(1);
  await page.reload();
  await expect(saysDone(page, NAME)).toBeVisible();
  await expect(entries(page, NAME)).toHaveCount(1);
  await expect(entries(page, NAME)).toContainText('45 min');

  await undo(page, NAME).click();
  await expect(entries(page, NAME)).toHaveCount(0);
  await removePlan(page, NAME);
});

test('a workout marked done offline is saved though its plan has gone', async ({ page, context, browser }) => {
  const NAME = 'Offline sprints';
  await setProfile(page);
  await planToday(page, 'HIIT', { name: NAME, minutes: '30' });
  await loadTodayForOffline(page, NAME);

  await context.setOffline(true);
  await page.goto('/today');
  await markDone(page, NAME).click();
  await markForm(page, NAME).getByRole('button', { name: 'Mark done' }).click();
  await expect(plannedChip(page, NAME, 'waiting to sync')).toBeVisible();

  const other = await browser.newContext({ storageState: PWA_STORAGE_STATE });
  const elsewhere = await other.newPage();
  await elsewhere.goto('/today');
  await removePlan(elsewhere, NAME);
  await other.close();

  await context.setOffline(false);
  await expect(entries(page, NAME)).toHaveCount(1);
  await expect(entries(page, NAME)).toContainText('30 min');
  await expect(planned(page, NAME)).toHaveCount(0);
  await page.reload();
  await expect(entries(page, NAME)).toHaveCount(1);
  await expect(planned(page, NAME)).toHaveCount(0);
  await deleteEntry(page, NAME);
});

test('a planned workout is skipped offline', async ({ page, context }) => {
  const NAME = 'Offline intervals';
  await setProfile(page);
  await planToday(page, 'HIIT', { name: NAME, minutes: '30' });
  await loadTodayForOffline(page, NAME);

  await context.setOffline(true);
  await page.goto('/today');
  await planned(page, NAME).getByRole('button', { name: `More for ${NAME}` }).click();
  // The two beside it need a connection.
  await expect(planned(page, NAME).getByRole('button', { name: 'Change' })).toBeDisabled();
  await expect(planned(page, NAME).getByRole('button', { name: 'Remove' })).toBeDisabled();
  await planned(page, NAME).getByRole('button', { name: 'Skip' }).click();
  await expect(plannedChip(page, NAME, 'waiting to sync')).toBeVisible();
  await page.reload();
  await expect(plannedChip(page, NAME, 'waiting to sync')).toBeVisible();

  await context.setOffline(false);
  await expect(plannedChip(page, NAME, 'Skipped')).toBeVisible();
  await page.reload();
  await expect(plannedChip(page, NAME, 'Skipped')).toBeVisible();
  await expect(entries(page, NAME)).toHaveCount(0);
  await planned(page, NAME).getByRole('button', { name: `Undo skipping ${NAME}` }).click();
  await removePlan(page, NAME);
});

test('a copy of Today from the day before offers Log offline, which starts and loses nothing', async ({ page, context }) => {
  const NAME = 'Offline plan pull';
  const SKIPPED = 'Offline plan swim';
  await setProfile(page);
  await planToday(page, 'New gym session', { name: NAME, minutes: '60' });
  await planToday(page, 'HIIT', { name: SKIPPED, minutes: '30' });
  await loadGymForOffline(page);
  await loadTodayForOffline(page, SKIPPED);
  const drawnOn = logDayFor(new Date());
  const heldOnPhone = () =>
    page.evaluate(() =>
      ['lifeos-gym-draft', 'lifeos-gym-waiting', 'lifeos-offline-queue'].map((key) => localStorage.getItem(key)),
    );

  // Something for the phone to lose.
  await context.setOffline(true);
  await page.goto('/today');
  await planned(page, SKIPPED).getByRole('button', { name: `More for ${SKIPPED}` }).click();
  await planned(page, SKIPPED).getByRole('button', { name: 'Skip' }).click();
  await expect(plannedChip(page, SKIPPED, 'waiting to sync')).toBeVisible();

  // The copy is of today, so the phone's clock goes a day on.
  await page.clock.setFixedTime(new Date(Date.now() + 24 * 3_600_000));
  await page.goto('/today');
  await expect(plannedChip(page, NAME, 'Not done')).toBeVisible();
  await expect(startLink(page, NAME)).toHaveCount(0);
  const log = planned(page, NAME).getByRole('link', { name: `Log ${NAME}` });
  await expect(log).toHaveAttribute('href', new RegExp(`^/gym\\?day=${drawnOn}&plan=`));
  const before = await heldOnPhone();
  expect(before.join()).toContain('workoutSkip');
  await log.click();
  await expect(page.getByRole('heading', { name: 'You’re offline.' })).toBeVisible();
  expect(await heldOnPhone()).toEqual(before);
  await page.goBack();
  await expect(plannedChip(page, NAME, 'Not done')).toBeVisible();
  await expect(log).toBeVisible();
  // Nor did it leave a session in progress on the session screen.
  await page.goto('/gym');
  await expect(page.getByRole('heading', { name: 'Start a session', level: 1 })).toBeVisible();

  await page.clock.setFixedTime(new Date());
  await page.goto('/today');
  await context.setOffline(false);
  await expect(plannedChip(page, SKIPPED, 'Skipped')).toBeVisible();
  await page.reload();
  await expect(plannedChip(page, SKIPPED, 'Skipped')).toBeVisible();
  await expect(startLink(page, NAME)).toBeVisible();
  await expect(entries(page, NAME)).toHaveCount(0);
  await planned(page, SKIPPED).getByRole('button', { name: `Undo skipping ${SKIPPED}` }).click();
  await removePlan(page, SKIPPED);
  await removePlan(page, NAME);
});
