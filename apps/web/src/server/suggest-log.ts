import type { IngredientKind, IngredientState, NutritionSource } from '@/db/schema';
import type { Per100g } from '@/domain/nutrition';

export type SavedLine = { ingredientId: string; name: string; grams: number };
export type NewLine = {
  ingredientId: null;
  name: string;
  state: IngredientState;
  kind: IngredientKind;
  grams: number;
  per100g: Per100g;
  source: NutritionSource;
  usdaFdcId: number | null;
};
export type MixLine = SavedLine | NewLine;

export type SuggestionPick =
  | { kind: 'meal'; recipeId: string; portions: number }
  | { kind: 'mix'; name: string; lines: MixLine[] };

/** "A", "A and B", "A, B and C". */
export function mixName(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
