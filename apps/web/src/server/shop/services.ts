import { createFakeShopClient } from '@/shops/woolworths/client-fake';
import { createWoolworthsClient, type ShopClient } from '@/shops/woolworths/client';
import { createFakeShopAi, createGatewayShopAi, type ShopAi } from './shop-ai';

export type ShopServices = { client: ShopClient; ai: ShopAi };

export function getShopServices(env: NodeJS.ProcessEnv = process.env): ShopServices {
  if (env.LIFEOS_FAKE_SHOP === '1') {
    if (env.VERCEL_ENV === 'production') {
      throw new Error('LIFEOS_FAKE_SHOP must not be set in production.');
    }
    return { client: createFakeShopClient(), ai: createFakeShopAi() };
  }
  return { client: createWoolworthsClient(), ai: createGatewayShopAi() };
}
