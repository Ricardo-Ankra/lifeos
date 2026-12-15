import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';
import type { Per100g } from '@/domain/nutrition';
import type { IngredientKind, IngredientState } from '@/db/schema';

// On the AI Gateway free tier; anthropic/claude-haiku-5.5 needs paid credit.
export const MEAL_AI_MODEL = 'google/gemini-2.5-flash-lite';

export type SavedRef = { id: string; name: string; state: IngredientState };

export type ParsedLine = {
  text: string;
  name: string;
  state: IngredientState;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kind: IngredientKind;
  savedId: string | null;
  search: string | null;
};

export type ResolveItem = {
  key: number;
  name: string;
  state: IngredientState;
  kind: IngredientKind;
  candidates: { fdcId: number; description: string }[];
};

export type Resolution = { key: number; fdcId: number | null; estimate: Per100g | null };

export interface MealAi {
  parse(text: string, saved: SavedRef[]): Promise<ParsedLine[]>;
  resolve(items: ResolveItem[]): Promise<Resolution[]>;
}

/** The AI could not be reached or gave an answer that could not be used. */
export class MealAiUnavailableError extends Error {
  constructor(message = 'The meal AI is unavailable.', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MealAiUnavailableError';
  }
}

const stateSchema = z.enum(['raw', 'cooked', 'na']);
const kindSchema = z.enum(['generic', 'packaged']);

const parseSchema = z.object({
  lines: z.array(
    z.object({
      text: z.string(),
      name: z.string(),
      state: stateSchema,
      quantity: z.number().nullable(),
      unit: z.string().nullable(),
      grams: z.number().nullable(),
      kind: kindSchema,
      savedId: z.string().nullable(),
      search: z.string().nullable(),
    }),
  ),
});

const resolveSchema = z.object({
  resolutions: z.array(
    z.object({
      key: z.number(),
      fdcId: z.number().nullable(),
      estimate: z
        .object({ kcal: z.number(), proteinG: z.number(), carbsG: z.number(), fatG: z.number() })
        .nullable(),
    }),
  ),
});

export const PARSE_SYSTEM_PROMPT = [
  'You turn a pasted recipe ingredient list into structured lines.',
  'Rules:',
  '- Return one entry per ingredient.',
  '- "text" is the fragment exactly as written.',
  '- "name" is the plain food name, without quantities or preparation words.',
  '- "grams" is the weight for the quantity as written. Convert cups, spoons, pieces and millilitres using the density of that particular food. Use null if you cannot tell.',
  '- "quantity" and "unit" are the amount and unit as written, or null.',
  '- Assume a food is as bought (raw, dry) unless the text says it is cooked.',
  '- Use state "na" for foods with no raw or cooked form, such as oil or sauce.',
  '- Use kind "packaged" for branded or processed products such as sauces, wraps, yoghurt and cereals. Otherwise use "generic".',
  '- Set "savedId" only when one of the saved ingredients is the same food in the same state. Otherwise null.',
  '- "search" is a short USDA FoodData Central style phrase for generic foods, such as "chicken, breast, raw". Null for packaged foods.',
].join('\n');

export function parsePrompt(text: string, saved: SavedRef[]): string {
  const savedList = saved.length
    ? saved.map((s) => `- id ${s.id}: ${s.name} (${s.state})`).join('\n')
    : '(none)';
  return `Saved ingredients:\n${savedList}\n\nIngredient list:\n${text}`;
}

export const RESOLVE_SYSTEM_PROMPT = [
  'You match foods to USDA FoodData Central entries.',
  'Rules:',
  '- For each item, pick the candidate that is the same food in the same state (raw, cooked or not applicable), and return its fdcId.',
  '- If no candidate is the same food in the same state, return fdcId null.',
  '- When fdcId is null, or the item is packaged, give an estimate per 100 g: kcal, proteinG, carbsG and fatG.',
  '- When you pick a candidate, estimate is null.',
  '- Return one entry per item, using the same key.',
].join('\n');

export function resolvePrompt(items: ResolveItem[]): string {
  return `Items:\n${JSON.stringify(items)}`;
}

function fail(call: 'parse' | 'resolve', err: unknown): MealAiUnavailableError {
  const name = err instanceof Error ? err.name : typeof err;
  const message = err instanceof Error ? err.message : String(err);
  console.error(`meal AI ${call} failed: ${name}: ${message}`);
  return new MealAiUnavailableError(undefined, { cause: err });
}

export function createGatewayMealAi(opts: { model?: LanguageModel; timeoutMs?: number } = {}): MealAi {
  const model = opts.model ?? MEAL_AI_MODEL;
  const timeoutMs = opts.timeoutMs ?? 20_000;

  return {
    async parse(text, saved) {
      try {
        const { output } = await generateText({
          model,
          system: PARSE_SYSTEM_PROMPT,
          prompt: parsePrompt(text, saved),
          output: Output.object({ schema: parseSchema }),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return output.lines;
      } catch (err) {
        throw fail('parse', err);
      }
    },
    async resolve(items) {
      if (items.length === 0) return [];
      try {
        const { output } = await generateText({
          model,
          system: RESOLVE_SYSTEM_PROMPT,
          prompt: resolvePrompt(items),
          output: Output.object({ schema: resolveSchema }),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return output.resolutions;
      } catch (err) {
        throw fail('resolve', err);
      }
    },
  };
}
