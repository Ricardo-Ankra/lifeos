import { chromium, type FullConfig } from '@playwright/test';
import { TEST_OWNER } from './test-owner';

export const STORAGE_STATE = 'e2e/.auth/owner.json';

/** Signs in once through the UI and saves the session so specs can reuse it. */
export async function signInAndSave(baseURL: string, statePath: string) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(TEST_OWNER.email);
  await page.getByLabel('Password').fill(TEST_OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/today');
  await page.context().storageState({ path: statePath });
  await browser.close();
}

// The webServer command has already prepared the database.
export default async function globalSetup(config: FullConfig) {
  await signInAndSave(config.projects[0].use.baseURL!, STORAGE_STATE);
}
