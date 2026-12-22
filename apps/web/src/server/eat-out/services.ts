import { noOfficialMenu, readOfficialMenu, type OfficialMenuReader } from './official-menus';
import { createFakeRestaurantAi } from './restaurant-ai-fake';
import { createGatewayRestaurantAi, type RestaurantAi } from './restaurant-ai';

/** The same rules as `getMealServices`: the fake with LIFEOS_FAKE_AI=1, or in development without a Gateway key. */
function usesFake(env: NodeJS.ProcessEnv): boolean {
  if (env.LIFEOS_FAKE_AI === '1') {
    if (env.VERCEL_ENV === 'production') {
      throw new Error('LIFEOS_FAKE_AI must not be set in production.');
    }
    return true;
  }
  return env.NODE_ENV !== 'production' && !env.AI_GATEWAY_API_KEY;
}

export function getRestaurantAi(env: NodeJS.ProcessEnv = process.env): RestaurantAi {
  return usesFake(env) ? createFakeRestaurantAi() : createGatewayRestaurantAi();
}

/** Chains' own published menus alongside the real AI. With the fake there are none, so the fake's menus are used. */
export function getOfficialMenuReader(env: NodeJS.ProcessEnv = process.env): OfficialMenuReader {
  return usesFake(env) ? noOfficialMenu : readOfficialMenu;
}
