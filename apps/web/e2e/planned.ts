import { expect, type Page } from '@playwright/test';

// A planned workout on Today, and how the owner gets one there. Shared by the runs with and without a service worker.

export const plannedPanel = (page: Page) => page.getByRole('region', { name: 'Planned workouts' });
export const planned = (page: Page, name: string) =>
  plannedPanel(page).getByRole('listitem').filter({ hasText: name });
export const entries = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Today’s entries' }).getByRole('listitem').filter({ hasText: name });
export const startLink = (page: Page, name: string) =>
  planned(page, name).getByRole('link', { name: `Start ${name}` });
export const markDone = (page: Page, name: string) =>
  planned(page, name).getByRole('button', { name: `Mark done: ${name}` });
export const markForm = (page: Page, name: string) => page.getByRole('form', { name: `Mark ${name} done` });
export const saysDone = (page: Page, name: string) => planned(page, name).getByText('Done', { exact: true });
export const undo = (page: Page, name: string) =>
  planned(page, name).getByRole('button', { name: `Undo done for ${name}` });

/** Plans a workout for today through the Week tab, which opens on today whatever day it is, and goes to Today. */
export async function planToday(
  page: Page,
  choice: string,
  { name, minutes }: { name?: string; minutes?: string } = {},
) {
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
export async function removePlan(page: Page, name: string) {
  await planned(page, name).getByRole('button', { name: `More for ${name}` }).click();
  await planned(page, name).getByRole('button', { name: 'Remove' }).click();
  await expect(planned(page, name)).toHaveCount(0);
}

export async function deleteEntry(page: Page, name: string) {
  await entries(page, name).getByRole('button', { name: new RegExp(`^Edit ${name}`) }).click();
  await entries(page, name).getByRole('button', { name: `Delete ${name}` }).click();
  await expect(entries(page, name)).toHaveCount(0);
}
