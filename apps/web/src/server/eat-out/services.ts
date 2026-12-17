import { createFakeRestaurantAi } from './restaurant-ai-fake';
import { createGatewayRestaurantAi, type RestaurantAi } from './restaurant-ai';

/** The same rules as `getMealServices`: the fake with LIFEOS_FAKE_AI=1, or in development without a Gateway key. */
export function getRestaurantAi(env: NodeJS.ProcessEnv = process.env): RestaurantAi {
  if (env.LIFEOS_FAKE_AI === '1') {
    if (env.VERCEL_ENV === 'production') {
      throw new Error('LIFEOS_FAKE_AI must not be set in production.');
    }
    return createFakeRestaurantAi();
  }
  if (env.NODE_ENV !== 'production' && !env.AI_GATEWAY_API_KEY) {
    return createFakeRestaurantAi();
  }
  return createGatewayRestaurantAi();
}
