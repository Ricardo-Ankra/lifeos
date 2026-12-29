import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';
import { describeError } from './errors';
import type { Per100g } from '@/domain/nutrition';
import type { Aim } from '@/domain/suggest';
import type { IngredientKind, IngredientState } from '@/db/schema';

// On the AI Gateway free tier; anthropic/claude-haiku-5.5 needs paid credit.
export const MEAL_AI_MODEL = 'google/gemini-2.5-flash-lite';

/** Photos are read by the same free-tier model, but the id is kept separate so it can change alone. */
export const PHOTO_AI_MODEL = 'google/gemini-2.5-flash-lite';

export type SavedRef = {
  id: string;
  name: string;
  state: IngredientState;
  /** What one serving of this food weighs, when the owner saved one. */
  servingG?: number | null;
  /** What the pack calls one serving, such as "2 biscuits". */
  servingName?: string | null;
};

/** A photo is either logged as a meal or scanned as a nutrition label to save. */
export type PhotoPurpose = 'log' | 'label';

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

export type PhotoMediaType = 'image/jpeg' | 'image/png' | 'image/webp';

export type Photo = { bytes: Uint8Array; mediaType: PhotoMediaType };

export type LabelReading = {
  name: string;
  energy: { value: number; unit: 'kj' | 'kcal' };
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Null when the label prints none, which is not the same as 0. */
  fibreG: number | null;
  basis: 'per100g' | 'perServing';
  servingG: number | null;
  servingName: string | null;
};

export type PhotoReading =
  | { kind: 'meal'; lines: ParsedLine[] }
  | { kind: 'label'; label: LabelReading }
  | { kind: 'none' };

/** A meal the AI proposed: a name and its foods. The app, not the AI, sets the amounts. */
export type MealIdea = { name: string; lines: ParsedLine[] };

export interface MealAi {
  parse(text: string, saved: SavedRef[], purpose?: ParsePurpose): Promise<ParsedLine[]>;
  resolve(items: ResolveItem[]): Promise<Resolution[]>;
  readPhoto(photo: Photo, note: string | null, saved: SavedRef[], purpose?: PhotoPurpose): Promise<PhotoReading>;
  suggest(aim: Aim, saved: SavedRef[]): Promise<MealIdea[]>;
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

const per100gSchema = z.object({
  kcal: z.number(),
  proteinG: z.number(),
  carbsG: z.number(),
  fatG: z.number(),
  fibreG: z.number().nullable(),
});

const lineSchema = z.object({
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
});

const parseSchema = z.object({ lines: z.array(lineSchema) });

const MAX_IDEAS = 3;
const MAX_IDEA_LINES = 6;

const suggestSchema = z.object({
  ideas: z
    .array(z.object({ name: z.string(), lines: z.array(lineSchema).max(MAX_IDEA_LINES) }))
    .max(MAX_IDEAS),
});

// Flat on purpose: Gemini structured output handles unions poorly.
const photoSchema = z.object({
  kind: z.enum(['meal', 'label', 'none']),
  lines: z.array(lineSchema),
  label: z
    .object({
      name: z.string(),
      energy: z.object({ value: z.number(), unit: z.enum(['kj', 'kcal']) }),
      proteinG: z.number(),
      carbsG: z.number(),
      fatG: z.number(),
      fibreG: z.number().nullable(),
      basis: z.enum(['per100g', 'perServing']),
      servingG: z.number().nullable(),
      servingName: z.string().nullable(),
    })
    .nullable(),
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

/**
 * For items with no candidates at all. Given a place for an fdcId, the AI makes one up and leaves the
 * estimate out, so this answer has none.
 */
const estimateSchema = z.object({
  resolutions: z.array(z.object({ key: z.number(), estimate: per100gSchema.nullable() })),
});

/** Gives every set of figures in an answer a fibre field: one left out is not known. */
function withFibreField(answer: unknown): unknown {
  if (Array.isArray(answer)) return answer.map(withFibreField);
  if (typeof answer !== 'object' || answer === null) return answer;
  const entries = Object.entries(answer).map(([key, value]) => [key, withFibreField(value)]);
  return { ...('fatG' in answer ? { fibreG: null } : {}), ...Object.fromEntries(entries) };
}

/**
 * The format of an answer. The AI is told that fibre is required, but a missing one never fails the
 * answer. On the whole answer, because inside it zod would tell the AI that the estimate is optional.
 */
const answerIn = <T extends z.ZodType>(schema: T) => Output.object({ schema: z.preprocess(withFibreField, schema) });

/** The rules both prompts share, after the ones on splitting and amounts. */
export const PHOTO_TIMEOUT_MS = 30_000;

/** The AI's "none" is trusted for foods that never have fibre; see `fibreOrNone`. */
export const FIBRE_RULE =
  '- "fibreG" is grams of dietary fibre per 100 g. It is 0 for plain meat, fish, eggs, plain dairy, oils and sugar. It is not 0 for anything crumbed, filled, sauced or made from any other plant. Do not change kcal or carbsG for it. Null when you cannot tell.';

const FIELD_RULES = [
  '- "name" is the plain food name, without quantities or preparation words.',
  '- "quantity" and "unit" are the amount and unit as written, or null.',
  '- "estimate" is your best estimate per 100 g of the food in that state: kcal, proteinG, carbsG, fatG and fibreG. Always give one. Include any coating, filling and frying oil. Keep kcal close to 4 x protein + 4 x carbs + 9 x fat.',
  FIBRE_RULE,
  '- Use state "na" for foods with no raw or cooked form, such as oil or sauce.',
  '- Use kind "packaged" for branded or processed products such as sauces, wraps, yoghurt and cereals. Otherwise use "generic".',
  '- Set "savedId" only when one of the saved ingredients is the same food in the same state. "Chicken" is not the same food as "chicken breast". Otherwise null.',
  '- "search" is a short USDA FoodData Central style phrase for generic foods, such as "chicken, breast, raw". Null for packaged foods.',
];

/** The arithmetic for a saved food's serving. It applies to a recipe, a typed note and a photo alike. */
const SERVING_RULE =
  '- When the amount is given in servings or pieces of a saved ingredient that lists a serving, work "grams" out from that serving. Two servings of a 45 g serving is 90 g. With a serving of 45 g (2 biscuits), one biscuit is 22.5 g. An amount written in grams always wins.';

/** Typed eaten notes only: a note with no amount for a saved food means one serving of it. */
const TYPED_NO_AMOUNT_RULE =
  '- When no amount is written for a saved ingredient that lists a serving, use one serving, and set "amountGuessed" to true wherever an unwritten amount is guessed.';

/** Photos almost never carry a written amount, so the serving is a unit to count, not a default. */
const PHOTO_SERVING_RULE =
  '- Count visible pieces or servings of a saved food against its serving; otherwise judge the portion from the photo.';

const TYPED_RULES = [
  '- "text" is the fragment exactly as written.',
  '- Assume a food is as bought (raw, dry) unless the text says it is cooked.',
];

const PHOTO_FOOD_RULES = [
  '- Food that is served, on a plate, in a bowl or in a container ready to eat, is cooked unless it is plainly raw, such as salad or fruit. Set "state" to match.',
  '- "grams" is the weight as served.',
  '- "search" names the food in that state, such as "rice, white, cooked".',
  '- "text" is a short description of the item as seen.',
];

export const PARSE_SYSTEM_PROMPT = [
  'You turn a pasted recipe ingredient list into structured lines.',
  'Rules:',
  '- Return one entry per ingredient.',
  '- "grams" is the weight for the quantity as written. Convert cups, spoons, pieces and millilitres using the density of that particular food. Use null if you cannot tell.',
  '- "amountGuessed" is always false.',
  SERVING_RULE,
  ...TYPED_RULES,
  ...FIELD_RULES,
].join('\n');

const EATEN_RULES = [
  '- Return one entry per food. When the note names the parts of a dish or drink ("coffee with milk", "toast and butter"), return one entry for each part. A dish named as a whole ("prawn rissole", "lasagne") is one entry.',
  '- Leave out anything the note says was not there, such as "no sugar" or "without cheese".',
  '- "grams" is the weight eaten, and is never null. When an amount is written, convert it using the density of that particular food.',
  '- When no amount is written, use a realistic amount for one adult and set "amountGuessed" to true. Otherwise "amountGuessed" is false.',
  '- Parts share realistic proportions. Milk in a mug of coffee or tea is about 40 g beside about 200 g of the drink. Butter on a slice of toast is about 7 g. Salad dressing is about 15 g.',
  '- A food eaten by the piece, with no number written, is one piece at its usual size. A small snack such as a rissole, samosa or meatball is about 50 g.',
  '- A drink is the drink as it is drunk, never powder or leaves.',
];

export const EATEN_SYSTEM_PROMPT = [
  'You turn a short note of what one person ate or drank into structured lines.',
  'Rules:',
  ...EATEN_RULES,
  SERVING_RULE,
  TYPED_NO_AMOUNT_RULE,
  ...TYPED_RULES,
  ...FIELD_RULES,
].join('\n');

export const PHOTO_SYSTEM_PROMPT = [
  'You read a photo of either a meal or a nutrition information label, with an optional note from the person who took it.',
  'Rules for a meal, which are the same as for a typed note of what was eaten:',
  ...EATEN_RULES,
  SERVING_RULE,
  PHOTO_SERVING_RULE,
  ...FIELD_RULES,
  ...PHOTO_FOOD_RULES,
  'Rules for the photo:',
  '- Judge portions against the plate, cutlery and hands in the photo.',
  '- Split a dish into parts only when the parts are visible.',
  '- Include visible oil and sauce.',
  '- Follow the note where it says something the photo cannot show.',
  '- Set "kind" to "meal" for food. Set "label" to null, and fill "lines".',
  '- Set "kind" to "label" for a nutrition information table, and read the name from the packet. Fill "label" and leave "lines" empty.',
  '- Read the per 100 g column when there is one. Otherwise read the per serving column and set "basis" to "perServing".',
  '- Give "energy" with its printed unit, "kj" or "kcal". Prefer kJ when both are printed.',
  '- "servingG" is the printed serving size in g or ml, or null.',
  '- "servingName" is what one serving is called on the pack, in a few words, such as "2 biscuits" or "1 bar", or null.',
  '- "fibreG" on a label is the dietary fibre it prints, in the same column as the other figures. "Less than 0.5 g" is 0.5. Never estimate the fibre on a label. With no fibre row it is 0 for plain meat, fish, eggs, plain dairy, oils and sugar, and null for anything else.',
  '- Set "kind" to "none" when neither food nor a label is visible. Fill nothing else.',
].join('\n');

export const SUGGEST_SYSTEM_PROMPT = [
  `You suggest up to ${MAX_IDEAS} simple meals for one person that fit the figures given.`,
  'Rules:',
  `- Each meal has a short "name" and at most ${MAX_IDEA_LINES} lines, one per food.`,
  '- Favour the saved ingredients listed, and otherwise foods sold in South African supermarkets.',
  '- Do not exceed the calories. Get close to the protein, and keep fat and carbs near what is asked.',
  '- "grams" is the weight of that food as eaten, and is never null. Set "amountGuessed" to false.',
  '- "text" is the food with its grams, such as "150 g chicken breast".',
  '- Use state "cooked" for food served cooked, such as meat, rice and pasta.',
  SERVING_RULE,
  ...FIELD_RULES,
].join('\n');

function formatSaved(saved: SavedRef[]): string {
  if (saved.length === 0) return '(none)';
  return saved
    .map((s) => {
      let line = `- id ${s.id}: ${s.name} (${s.state})`;
      if (typeof s.servingG === 'number' && s.servingG > 0) {
        line += `, serving ${Math.round(s.servingG * 10) / 10} g`;
        if (s.servingName) line += ` (${s.servingName})`;
      }
      return line;
    })
    .join('\n');
}

export function parsePrompt(text: string, saved: SavedRef[]): string {
  const savedList = formatSaved(saved);
  return `Saved ingredients:\n${savedList}\n\nIngredient list:\n${text}`;
}

const gramsOf = (n: number) => Math.round(Math.max(0, n) * 10) / 10;

export function suggestPrompt(aim: Aim, saved: SavedRef[]): string {
  const figures = `${Math.round(aim.kcalCeiling)} kcal at most, ${gramsOf(aim.proteinG)} g protein, ${gramsOf(aim.fatG)} g fat and ${gramsOf(aim.carbsG)} g carbs`;
  return `What is left to eat: ${figures}.\n\nSaved ingredients:\n${formatSaved(saved)}`;
}

export function photoNotePrompt(note: string | null, saved: SavedRef[], purpose: PhotoPurpose = 'log'): string {
  const savedList = formatSaved(saved);
  const scan =
    purpose === 'label'
      ? 'The person is scanning a nutrition label to save it. Set "kind" to "none" when no nutrition information table is visible.\n\n'
      : '';
  return `${scan}Saved ingredients:\n${savedList}\n\nNote from the eater:\n${note?.trim() || '(none)'}`;
}

export const RESOLVE_SYSTEM_PROMPT = [
  'You match foods to USDA FoodData Central entries.',
  'Rules:',
  '- For each item, pick the candidate that is the same food in the same state (raw, cooked or not applicable), and return its fdcId.',
  '- A drink matches the drink as it is drunk, never its powder or leaves.',
  '- If no candidate is the same food in the same state, return fdcId null.',
  '- When fdcId is null, or the item is packaged, give an estimate per 100 g: kcal, proteinG, carbsG, fatG and fibreG.',
  FIBRE_RULE,
  '- When you pick a candidate, estimate is null.',
  '- Return one entry per item, using the same key.',
].join('\n');

export function resolvePrompt(items: ResolveItem[]): string {
  return `Items:\n${JSON.stringify(items)}`;
}

/** True when the AI refused because too many requests came in a minute (HTTP 429). */
export function isAiBusy(err: unknown): boolean {
  if (!(err instanceof MealAiUnavailableError)) return false;
  const status = (e: unknown) => (e as { statusCode?: unknown } | null | undefined)?.statusCode;
  const cause = err.cause as { cause?: unknown } | null | undefined;
  return status(cause) === 429 || status(cause?.cause) === 429;
}

function fail(call: 'parse' | 'resolve' | 'readPhoto' | 'suggest', err: unknown): MealAiUnavailableError {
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
          output: answerIn(parseSchema),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return output.lines;
      } catch (err) {
        throw fail('parse', err);
      }
    },
    async resolve(items) {
      if (items.length === 0) return [];
      const call = { model, system: RESOLVE_SYSTEM_PROMPT, prompt: resolvePrompt(items) };
      try {
        if (items.every((i) => i.candidates.length === 0)) {
          const { output } = await generateText({
            ...call,
            output: answerIn(estimateSchema),
            abortSignal: AbortSignal.timeout(timeoutMs),
          });
          return output.resolutions.map((r) => ({ ...r, fdcId: null }));
        }
        const { output } = await generateText({
          ...call,
          output: answerIn(resolveSchema),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return output.resolutions;
      } catch (err) {
        throw fail('resolve', err);
      }
    },
    async suggest(aim, saved) {
      try {
        const { output } = await generateText({
          model,
          system: SUGGEST_SYSTEM_PROMPT,
          prompt: suggestPrompt(aim, saved),
          output: answerIn(suggestSchema),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return output.ideas;
      } catch (err) {
        throw fail('suggest', err);
      }
    },
    async readPhoto(photo, note, saved, purpose = 'log') {
      try {
        const { output } = await generateText({
          model: opts.model ?? PHOTO_AI_MODEL,
          system: PHOTO_SYSTEM_PROMPT,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'file', data: photo.bytes, mediaType: photo.mediaType },
                { type: 'text', text: photoNotePrompt(note, saved, purpose) },
              ],
            },
          ],
          output: answerIn(photoSchema),
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
        });
        if (output.kind === 'meal') return { kind: 'meal', lines: output.lines };
        if (output.kind === 'label' && output.label) return { kind: 'label', label: output.label };
        return { kind: 'none' };
      } catch (err) {
        throw fail('readPhoto', err);
      }
    },
  };
}
