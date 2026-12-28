import { expect, test, type Page } from '@playwright/test';
import { logDayFor } from '../src/domain/dates';
import { fillSettings } from './profile';

// Runs first, in the `fresh` project, while the database has no profile yet.
test.use({ storageState: 'e2e/.auth/owner.json' });

for (const screen of ['today', 'progress'] as const) {
  test(`${screen} asks for the profile first`, async ({ page }) => {
    await page.goto(`/${screen}`);
    await expect(page.getByText('Finish your profile so LifeOS can work out your burn.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Settings' })).toHaveAttribute('href', '/settings');
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('href', `/settings?from=${screen}`);
    await expect(page.getByRole('form')).toHaveCount(0);
  });
}

const gymSessions = (page: Page) => page.getByRole('region', { name: 'Gym sessions' });

test('today still shows a gym session refused for want of a weight', async ({ page }) => {
  const session = {
    id: crypto.randomUUID(),
    name: 'First push',
    day: logDayFor(new Date()),
    startedAt: new Date().toISOString(),
    exercises: [
      {
        exercise: { id: crypto.randomUUID(), name: 'Bench press', kind: 'weighted' },
        sets: [{ weightKg: 80, reps: 5 }],
      },
    ],
    minutes: 40,
    hard: false,
  };
  await page.addInitScript(
    (text) => localStorage.setItem('lifeos-gym-waiting', text),
    JSON.stringify({ v: 1, waiting: [{ session, refused: null }] }),
  );
  await page.goto('/today');
  await expect(page.getByText('Finish your profile so LifeOS can work out your burn.')).toBeVisible();
  await expect(gymSessions(page)).toContainText('Add your weight in Settings to get an estimate, or enter the energy.');
  await expect(gymSessions(page).getByRole('link', { name: 'Fix First push' })).toBeVisible();
});

test('a complete profile with no goal asks for a goal', async ({ page }) => {
  await page.goto('/goal');
  await expect(page.getByText('Finish your profile so LifeOS can work out your burn.')).toBeVisible();

  await fillSettings(page);
  await expect(page.getByRole('region', { name: 'Goal' })).toContainText('No goal set yet.');
  await expect(page.getByLabel('Protein (g)')).toHaveAttribute('placeholder', 'Set your goal first');
  await expect(page.getByLabel('Minimum daily intake (kcal)')).toHaveAttribute('placeholder', /^\d+$/);

  for (const screen of ['today', 'progress']) {
    await page.goto(`/${screen}`);
    await expect(page.getByText('Set a goal so LifeOS can work out what to eat.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Set a goal' })).toHaveAttribute('href', '/goal?from=progress');
  }

  // A gym session in progress still shows beside it.
  await page.goto('/gym');
  await page.getByRole('button', { name: 'Start empty' }).click();
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(page.getByText('Set a goal so LifeOS can work out what to eat.')).toBeVisible();
  await expect(gymSessions(page).getByRole('link', { name: 'Continue Gym session' })).toBeVisible();
});
