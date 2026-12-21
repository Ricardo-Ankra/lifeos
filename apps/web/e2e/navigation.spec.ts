import { expect, test, type Page } from '@playwright/test';
import { setProfile } from './profile';

test.use({ storageState: 'e2e/.auth/owner.json' });

test('every tab has Settings in the same place', async ({ page }) => {
  await setProfile(page);
  for (const tab of ['today', 'week', 'shop', 'meals', 'progress']) {
    await page.goto(`/${tab}`);
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute(
      'href',
      `/settings?from=${tab}`,
    );
  }
});

test('Settings goes back to the tab it came from', async ({ page }) => {
  await setProfile(page);
  await page.goto('/shop');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\?from=shop$/);
  await page.getByRole('link', { name: 'Back to Shop' }).click();
  await expect(page).toHaveURL(/\/shop$/);
});

const library = (page: Page) => page.getByRole('navigation', { name: 'Library' });

test('the Meals tab holds meals, foods and restaurants', async ({ page }) => {
  await setProfile(page);
  await page.goto('/meals');
  const nav = library(page);
  await expect(nav.getByRole('link', { name: 'Meals', exact: true })).toHaveAttribute('href', '/meals');
  await expect(nav.getByRole('link', { name: 'My foods', exact: true })).toHaveAttribute('href', '/meals/foods');
  await expect(nav.getByRole('link', { name: 'Restaurants', exact: true })).toHaveAttribute('href', '/eat-out');
  await expect(nav.getByRole('link', { name: 'Meals', exact: true })).toHaveAttribute('aria-current', 'page');

  await nav.getByRole('link', { name: 'My foods', exact: true }).click();
  await expect(page).toHaveURL(/\/meals\/foods$/);
  await expect(page.getByRole('heading', { name: 'Meals', level: 1 })).toBeVisible();
  await expect(library(page).getByRole('link', { name: 'My foods', exact: true })).toHaveAttribute('aria-current', 'page');

  await library(page).getByRole('link', { name: 'Restaurants', exact: true }).click();
  await expect(page).toHaveURL(/\/eat-out$/);
  await expect(page.getByRole('heading', { name: 'Meals', level: 1 })).toBeVisible();
  await expect(library(page).getByRole('link', { name: 'Restaurants', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Meals', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
});

test('the library switch fits one line at 360 px', async ({ page }) => {
  await setProfile(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/meals');
  const ys: number[] = [];
  for (const name of ['Meals', 'My foods', 'Restaurants']) {
    const box = await library(page).getByRole('link', { name, exact: true }).boundingBox();
    ys.push(box?.y ?? -1);
  }
  expect(ys[0]).toBeGreaterThan(0);
  expect(ys[1]).toBe(ys[0]);
  expect(ys[2]).toBe(ys[0]);
});

test('a restaurant keeps the library header', async ({ page }) => {
  await setProfile(page);
  await page.goto('/eat-out');
  await page.getByLabel('Restaurant, and area if it helps').fill('steers');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(page).toHaveURL(/\/eat-out\?r=[0-9a-f-]{36}$/);
  await expect(library(page).getByRole('link', { name: 'Restaurants', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
});
