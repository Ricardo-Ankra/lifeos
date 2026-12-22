import { describe, expect, it } from 'vitest';
import { noOfficialMenu, readOfficialMenu } from './official-menus';
import { getOfficialMenuReader, getRestaurantAi } from './services';

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe('getRestaurantAi', () => {
  it('the fake flag gives the fake', () => {
    const ai = getRestaurantAi(env({ LIFEOS_FAKE_AI: '1', NODE_ENV: 'development', AI_GATEWAY_API_KEY: 'k' }));
    expect('calls' in ai).toBe(true);
  });

  it('the fake flag on Vercel production throws', () => {
    expect(() =>
      getRestaurantAi(env({ LIFEOS_FAKE_AI: '1', VERCEL_ENV: 'production', NODE_ENV: 'production' })),
    ).toThrow();
  });

  it('development without a gateway key gives the fake', () => {
    const ai = getRestaurantAi(env({ NODE_ENV: 'development' }));
    expect('calls' in ai).toBe(true);
  });

  it('development with a key gives the gateway', () => {
    const ai = getRestaurantAi(env({ NODE_ENV: 'development', AI_GATEWAY_API_KEY: 'k' }));
    expect('calls' in ai).toBe(false);
    expect(typeof ai.search).toBe('function');
  });

  it('production gives the gateway', () => {
    const ai = getRestaurantAi(env({ NODE_ENV: 'production' }));
    expect('calls' in ai).toBe(false);
  });
});

describe('getOfficialMenuReader', () => {
  it('reads no chain with the fake, so tests and e2e get the fake menus', () => {
    expect(getOfficialMenuReader(env({ LIFEOS_FAKE_AI: '1', NODE_ENV: 'development', AI_GATEWAY_API_KEY: 'k' }))).toBe(noOfficialMenu);
    expect(getOfficialMenuReader(env({ NODE_ENV: 'development' }))).toBe(noOfficialMenu);
  });

  it('reads the chains with the gateway', () => {
    expect(getOfficialMenuReader(env({ NODE_ENV: 'production' }))).toBe(readOfficialMenu);
    expect(getOfficialMenuReader(env({ NODE_ENV: 'development', AI_GATEWAY_API_KEY: 'k' }))).toBe(readOfficialMenu);
  });
});
