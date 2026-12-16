import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';
import { MEAL_AI_MODEL } from '../meal-ai';
import { logUnexpected } from '../errors';

export interface ShopAi {
  /** Up to 3 of the given category paths that could hold the ingredient. */
  pickCategories(ingredientName: string, paths: string[]): Promise<string[]>;
  /** Grams raw per 100 g cooked, 10 to 300, or null when unknown. */
  rawYield(cookedName: string, rawName: string): Promise<number | null>;
}

const MAX_CATEGORIES = 3;

const pickSchema = z.object({ categories: z.array(z.string()) });
const yieldSchema = z.object({ rawGramsPer100gCooked: z.number().nullable() });

export const PICK_SYSTEM_PROMPT = [
  'You choose supermarket categories where an ingredient is sold.',
  'Rules:',
  '- You get an ingredient name and a list of category names.',
  '- Return up to 3 category names from that list, best match first, copied exactly.',
  '- Return an empty list if none of them fit.',
].join('\n');

export const YIELD_SYSTEM_PROMPT = [
  'You estimate how much a food weighs raw compared with cooked.',
  'Return the grams of the raw food needed to make 100 g of the cooked food, for example about 35 for rice.',
  'Return null if you cannot tell.',
].join('\n');

function lastSegment(path: string): string {
  return (path.split('/').filter(Boolean).pop() ?? '').replace(/-/g, ' ');
}

export function createGatewayShopAi(opts: { model?: LanguageModel; timeoutMs?: number } = {}): ShopAi {
  const model = opts.model ?? MEAL_AI_MODEL;
  const timeoutMs = opts.timeoutMs ?? 20_000;

  return {
    async pickCategories(ingredientName, paths) {
      if (paths.length === 0) return [];
      const byName = new Map<string, string[]>();
      for (const path of paths) {
        const name = lastSegment(path);
        byName.set(name, [...(byName.get(name) ?? []), path]);
      }
      try {
        const { output } = await generateText({
          model,
          system: PICK_SYSTEM_PROMPT,
          prompt: `Ingredient: ${ingredientName}\n\nCategories:\n${[...byName.keys()].map((n) => `- ${n}`).join('\n')}`,
          output: Output.object({ schema: pickSchema }),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        const picked: string[] = [];
        for (const name of output.categories) {
          for (const path of byName.get(name.trim()) ?? []) {
            if (!picked.includes(path)) picked.push(path);
          }
        }
        return picked.slice(0, MAX_CATEGORIES);
      } catch (err) {
        logUnexpected('shop AI category pick', err);
        return [];
      }
    },

    async rawYield(cookedName, rawName) {
      try {
        const { output } = await generateText({
          model,
          system: YIELD_SYSTEM_PROMPT,
          prompt: `Cooked food: ${cookedName}\nRaw food: ${rawName}`,
          output: Output.object({ schema: yieldSchema }),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        const grams = output.rawGramsPer100gCooked;
        return grams !== null && Number.isFinite(grams) && grams >= 10 && grams <= 300 ? grams : null;
      } catch (err) {
        logUnexpected('shop AI raw yield', err);
        return null;
      }
    },
  };
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
}

/** Deterministic stand-in for the Gateway AI, used in development and tests. */
export function createFakeShopAi(): ShopAi {
  return {
    async pickCategories(ingredientName, paths) {
      const wanted = new Set(words(ingredientName));
      return paths.filter((p) => words(lastSegment(p)).some((w) => wanted.has(w))).slice(0, MAX_CATEGORIES);
    },
    async rawYield(cookedName, rawName) {
      return /rice|pasta/i.test(`${cookedName} ${rawName}`) ? 35 : 100;
    },
  };
}
