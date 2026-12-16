import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';
import { describeError } from './errors';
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
  /** True when the text gave no amount and `grams` is a typical serving. */
  amountGuessed?: boolean;
  /** The AI's own figures, for when USDA does not have the food. */
  estimate?: Per100g | null;
  kind: IngredientKind;
  savedId: string | null;
  search: string | null;
};

/** Food that was eaten gets a typical serving when no amount is typed. A recipe does not: the amount could be for any number of people. */
export type ParsePurpose = 'recipe' | 'eaten';

export type ResolveItem = {
  key: number;
  name: string;
  state: IngredientState;
  kind: IngredientKind;
  candidates: { fdcId: number; description: string }[];
};

export type Resolution = { key: number; fdcId: number | null; estimate: Per100g | null };

export interface MealAi {
  parse(text: string, saved: SavedRef[], purpose?: ParsePurpose): Promise<ParsedLine[]>;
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

const per100gSchema = z.object({ kcal: z.number(), proteinG: z.number(), carbsG: z.number(), fatG: z.number() });

const parseSchema = z.object({
  lines: z.array(
    z.object({
      text: z.string(),
      name: z.string(),
      state: stateSchema,
      quantity: z.number().nullable(),
      unit: z.string().nullable(),
      grams: z.number().nullable(),
      amountGuessed: z.boolean(),
      estimate: per100gSchema.nullable(),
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
      estimate: per100gSchema.nullable(),
    }),
  ),
});

/** The rules both prompts share, after the ones on splitting and amounts. */
const FIELD_RULES = [
  '- "text" is the fragment exactly as written.',
  '- "name" is the plain food name, without quantities or preparation words.',
  '- "quantity" and "unit" are the amount and unit as written, or null.',
  '- "estimate" is your best estimate per 100 g of the food in that state: kcal, proteinG, carbsG and fatG. Always give one. Include any coating, filling and frying oil. Keep kcal close to 4 x protein + 4 x carbs + 9 x fat.',
  '- Assume a food is as bought (raw, dry) unless the text says it is cooked.',
  '- Use state "na" for foods with no raw or cooked form, such as oil or sauce.',
  '- Use kind "packaged" for branded or processed products such as sauces, wraps, yoghurt and cereals. Otherwise use "generic".',
  '- Set "savedId" only when one of the saved ingredients is the same food in the same state. "Chicken" is not the same food as "chicken breast". Otherwise null.',
  '- "search" is a short USDA FoodData Central style phrase for generic foods, such as "chicken, breast, raw". Null for packaged foods.',
];

export const PARSE_SYSTEM_PROMPT = [
  'You turn a pasted recipe ingredient list into structured lines.',
  'Rules:',
  '- Return one entry per ingredient.',
  '- "grams" is the weight for the quantity as written. Convert cups, spoons, pieces and millilitres using the density of that particular food. Use null if you cannot tell.',
  '- "amountGuessed" is always false.',
  ...FIELD_RULES,
].join('\n');

export const EATEN_SYSTEM_PROMPT = [
  'You turn a short note of what one person ate or drank into structured lines.',
  'Rules:',
  '- Return one entry per food. When the note names the parts of a dish or drink ("coffee with milk", "toast and butter"), return one entry for each part. A dish named as a whole ("prawn rissole", "lasagne") is one entry.',
  '- Leave out anything the note says was not there, such as "no sugar" or "without cheese".',
  '- "grams" is the weight eaten, and is never null. When an amount is written, convert it using the density of that particular food.',
  '- When no amount is written, use a realistic amount for one adult and set "amountGuessed" to true. Otherwise "amountGuessed" is false.',
  '- Parts share realistic proportions. Milk in a mug of coffee or tea is about 40 g beside about 200 g of the drink. Butter on a slice of toast is about 7 g. Salad dressing is about 15 g.',
  '- A food eaten by the piece, with no number written, is one piece at its usual size. A small snack such as a rissole, samosa or meatball is about 50 g.',
  '- A drink is the drink as it is drunk, never powder or leaves.',
  ...FIELD_RULES,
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
  '- A drink matches the drink as it is drunk, never its powder or leaves.',
  '- If no candidate is the same food in the same state, return fdcId null.',
  '- When fdcId is null, or the item is packaged, give an estimate per 100 g: kcal, proteinG, carbsG and fatG.',
  '- When you pick a candidate, estimate is null.',
  '- Return one entry per item, using the same key.',
].join('\n');

export function resolvePrompt(items: ResolveItem[]): string {
  return `Items:\n${JSON.stringify(items)}`;
}

function fail(call: 'parse' | 'resolve', err: unknown): MealAiUnavailableError {
  console.error(`meal AI ${call} failed: ${describeError(err)}`);
  return new MealAiUnavailableError(undefined, { cause: err });
}

export function createGatewayMealAi(opts: { model?: LanguageModel; timeoutMs?: number } = {}): MealAi {
  const model = opts.model ?? MEAL_AI_MODEL;
  const timeoutMs = opts.timeoutMs ?? 20_000;

  return {
    async parse(text, saved, purpose = 'recipe') {
      try {
        const { output } = await generateText({
          model,
          system: purpose === 'eaten' ? EATEN_SYSTEM_PROMPT : PARSE_SYSTEM_PROMPT,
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
