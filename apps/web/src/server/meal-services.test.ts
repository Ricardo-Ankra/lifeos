import { describe, expect, it } from 'vitest';
import { getMealServices } from './meal-services';

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe('getMealServices', () => {
  it('services: fake flag gives fakes', async () => {
    const s = getMealServices(env({ LIFEOS_FAKE_AI: '1', NODE_ENV: 'development' }));
    expect(s.usda).not.toBeNull();
    const lines = await s.ai.parse('100 g rice', []);
    expect(lines).toHaveLength(1);
  });

  it('services: development without a gateway key gives fakes', () => {
    const s = getMealServices(env({ NODE_ENV: 'development' }));
    expect(s.usda).not.toBeNull();
  });

  it('services: production without keys gives gateway and null usda', () => {
    const s = getMealServices(env({ NODE_ENV: 'production' }));
    expect(s.usda).toBeNull();
    expect(typeof s.ai.parse).toBe('function');
  });

  it('services: production with a USDA key gives a USDA client', () => {
    const s = getMealServices(env({ NODE_ENV: 'production', USDA_API_KEY: 'k' }));
    expect(s.usda).not.toBeNull();
  });

  it('services: fake flag on Vercel production throws', () => {
    expect(() =>
      getMealServices(env({ LIFEOS_FAKE_AI: '1', VERCEL_ENV: 'production', NODE_ENV: 'production' })),
    ).toThrow();
  });
});
