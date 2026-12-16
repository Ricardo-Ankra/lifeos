import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { createFakeShopAi, createGatewayShopAi } from './shop-ai';

function modelReturning(json: unknown, seen?: { prompt?: unknown }) {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      if (seen) seen.prompt = options.prompt;
      return {
        content: [{ type: 'text', text: JSON.stringify(json) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 20, text: 20, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const paths = [
  '/browse/food-south-africa/pantry/porridge-oats',
  '/browse/food-south-africa/pantry/breakfast-cereals-bars',
  '/browse/food-south-africa/frozen-food/porridge-oats',
  '/browse/food-south-africa/bakery/bread',
  '/browse/food-south-africa/bakery/rolls',
];

describe('gateway shop AI', () => {
  it('drops unknown names, maps back to paths and caps at 3', async () => {
    const seen: { prompt?: unknown } = {};
    const ai = createGatewayShopAi({
      model: modelReturning(
        { categories: ['porridge oats', 'made up', 'breakfast cereals bars', 'bread', 'rolls'] },
        seen,
      ),
    });
    const result = await ai.pickCategories('rolled oats', paths);
    expect(result).toEqual([paths[0], paths[2], paths[1]]);
    const text = JSON.stringify(seen.prompt);
    expect(text).toContain('rolled oats');
    expect(text).toContain('porridge oats');
    expect(text).not.toContain('browse');
  });

  it('a yield outside 10 to 300 becomes null', async () => {
    expect(await createGatewayShopAi({ model: modelReturning({ rawGramsPer100gCooked: 400 }) }).rawYield('cooked rice', 'rice')).toBeNull();
    expect(await createGatewayShopAi({ model: modelReturning({ rawGramsPer100gCooked: 35 }) }).rawYield('cooked rice', 'rice')).toBe(35);
    expect(await createGatewayShopAi({ model: modelReturning({ rawGramsPer100gCooked: null }) }).rawYield('x', 'y')).toBeNull();
  });

  it('a model error gives [] and null and logs', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('boom');
      },
    });
    const ai = createGatewayShopAi({ model });
    expect(await ai.pickCategories('oats', paths)).toEqual([]);
    expect(await ai.rawYield('a', 'b')).toBeNull();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('sends nothing when there are no categories', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('must not be called');
      },
    });
    expect(await createGatewayShopAi({ model }).pickCategories('oats', [])).toEqual([]);
  });
});

describe('fake shop AI', () => {
  it('picks paths sharing a word and yields 35 for rice and pasta', async () => {
    const ai = createFakeShopAi();
    expect(await ai.pickCategories('rolled oats', paths)).toEqual([paths[0], paths[2]]);
    expect(await ai.rawYield('cooked rice', 'rice')).toBe(35);
    expect(await ai.rawYield('cooked pasta', 'pasta')).toBe(35);
    expect(await ai.rawYield('cooked oats', 'oats')).toBe(100);
  });
});
