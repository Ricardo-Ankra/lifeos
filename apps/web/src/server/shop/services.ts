import { createFakeShopClient } from '@/shops/woolworths/client-fake';
import { createWoolworthsClient, type ShopClient } from '@/shops/woolworths/client';
import { createFakeShopAi, createGatewayShopAi, type ShopAi } from './shop-ai';

export type ShopServices = { client: ShopClient; ai: ShopAi };

/**
 * The one real client for this server instance, made on first use. Every action, the Settings
 * refresh and the scheduled run share it, so its one-at-a-time queue, its gap between requests and
 * its cached robots.txt hold across them, not only within one call.
 */
let sharedClient: ShopClient | null = null;

export function getShopServices(env: NodeJS.ProcessEnv = process.env): ShopServices {
  if (env.LIFEOS_FAKE_SHOP === '1') {
    if (env.VERCEL_ENV === 'production') {
      throw new Error('LIFEOS_FAKE_SHOP must not be set in production.');
    }
    return { client: createFakeShopClient(), ai: createFakeShopAi() };
  }
  sharedClient ??= createWoolworthsClient();
  return { client: sharedClient, ai: createGatewayShopAi() };
}
