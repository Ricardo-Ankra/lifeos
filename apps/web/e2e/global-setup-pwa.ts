import type { FullConfig } from '@playwright/test';
import { signInAndSave } from './global-setup';

export const PWA_STORAGE_STATE = 'e2e/.auth/owner-pwa.json';

export default async function globalSetupPwa(config: FullConfig) {
  await signInAndSave(config.projects[0].use.baseURL!, PWA_STORAGE_STATE);
}
