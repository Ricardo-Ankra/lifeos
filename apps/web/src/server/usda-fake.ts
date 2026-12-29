import type { UsdaCandidate, UsdaClient } from './usda';

function food(
  fdcId: number,
  description: string,
  kcal: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
  fibreG: number,
): UsdaCandidate {
  return { fdcId, description, per100g: { kcal, proteinG, carbsG, fatG, fibreG } };
}

/** Per 100 g. Used in development and tests in place of the real USDA API. */
export const FAKE_USDA_FOODS: UsdaCandidate[] = [
  food(9000001, 'Chicken, breast, boneless, skinless, raw', 106, 22.5, 0, 1.93, 0),
  food(9000002, 'Rice, basmati, white, raw', 365, 7.13, 80, 0.66, 1.3),
  food(9000003, 'Rice, white, cooked', 130, 2.69, 28.2, 0.28, 0.4),
  food(9000004, 'Egg, whole, raw, fresh', 143, 12.6, 0.72, 9.51, 0),
  food(9000005, 'Avocado, raw', 160, 2, 8.53, 14.7, 6.7),
  food(9000006, 'Oil, olive', 884, 0, 0, 100, 0),
  food(9000007, 'Bread, whole-wheat', 252, 12.3, 42.7, 3.5, 6),
  food(9000008, 'Butter, salted', 717, 0.85, 0.06, 81.1, 0),
];

export function createFakeUsdaClient(): UsdaClient {
  return {
    async search(query) {
      const words = query
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter((w) => w.length >= 3);
      return FAKE_USDA_FOODS.filter((f) => {
        const d = f.description.toLowerCase();
        return words.every((w) => d.includes(w));
      }).slice(0, 5);
    },
    async get(fdcId) {
      return FAKE_USDA_FOODS.find((f) => f.fdcId === fdcId) ?? null;
    },
  };
}
