import { createFakeMealAi } from './meal-ai-fake';
import { createGatewayMealAi, type MealAi } from './meal-ai';
import { createUsdaClient, type UsdaClient } from './usda';
import { createFakeUsdaClient } from './usda-fake';

/** `usda: null` means USDA is unavailable (no key configured). */
export type MealServices = { ai: MealAi; usda: UsdaClient | null };

export function getMealServices(env: NodeJS.ProcessEnv = process.env): MealServices {
  if (env.LIFEOS_FAKE_AI === '1') {
    if (env.VERCEL_ENV === 'production') {
      throw new Error('LIFEOS_FAKE_AI must not be set in production.');
    }
    return { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
  }
  if (env.NODE_ENV !== 'production' && !env.AI_GATEWAY_API_KEY) {
    return { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
  }
  return {
    ai: createGatewayMealAi(),
    usda: env.USDA_API_KEY ? createUsdaClient({ apiKey: env.USDA_API_KEY }) : null,
  };
}
