import { cleanFibre } from '@/domain/fibre';
import type { Per100g } from '@/domain/nutrition';

export type UsdaCandidate = { fdcId: number; description: string; per100g: Per100g };

export interface UsdaClient {
  search(query: string): Promise<UsdaCandidate[]>;
  get(fdcId: number): Promise<UsdaCandidate | null>;
}

/** USDA could not be reached or answered with an error. */
export class UsdaUnavailableError extends Error {
  constructor(message = 'USDA FoodData Central is unavailable.') {
    super(message);
    this.name = 'UsdaUnavailableError';
  }
}

/** Search results use `nutrientId` and `value`; the single-food endpoint uses `nutrient.id` and `amount`. */
export type UsdaNutrient = {
  nutrientId?: number;
  value?: number;
  nutrient?: { id: number };
  amount?: number;
};

const ENERGY_KCAL = 1008;
const ENERGY_ATWATER_SPECIFIC = 2048;
const ENERGY_ATWATER_GENERAL = 2047;
const PROTEIN = 1003;
const FAT = 1004;
const CARBS = 1005;
const FIBRE = 1079;

/** Per 100 g macros, fibre and energy, or null when energy cannot be determined. A missing macro is 0; missing fibre is not known. */
export function per100gFromUsda(nutrients: UsdaNutrient[]): Per100g | null {
  const byId = new Map<number, number>();
  for (const n of nutrients) {
    const id = n.nutrientId ?? n.nutrient?.id;
    const value = n.value ?? n.amount;
    if (id !== undefined && value !== undefined && Number.isFinite(value)) byId.set(id, value);
  }
  const macro = (id: number) => Math.max(0, byId.get(id) ?? 0);
  const proteinG = macro(PROTEIN);
  const carbsG = macro(CARBS);
  const fatG = macro(FAT);

  let kcal = byId.get(ENERGY_KCAL) ?? byId.get(ENERGY_ATWATER_SPECIFIC) ?? byId.get(ENERGY_ATWATER_GENERAL);
  if (kcal === undefined) {
    if (!byId.has(PROTEIN) || !byId.has(CARBS) || !byId.has(FAT)) return null;
    kcal = 4 * proteinG + 4 * carbsG + 9 * fatG;
  }
  return { kcal, proteinG, carbsG, fatG, fibreG: cleanFibre(byId.get(FIBRE)) };
}

const BASE = 'https://api.nal.usda.gov/fdc/v1';

type SearchFood = { fdcId: number; description: string; foodNutrients?: UsdaNutrient[] };

export function createUsdaClient(opts: {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): UsdaClient {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const key = encodeURIComponent(opts.apiKey);

  async function request(url: string): Promise<Response> {
    try {
      return await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new UsdaUnavailableError();
    }
  }

  async function readJson(res: Response): Promise<unknown> {
    try {
      return await res.json();
    } catch {
      throw new UsdaUnavailableError();
    }
  }

  function toCandidate(food: SearchFood): UsdaCandidate | null {
    const per100g = per100gFromUsda(food.foodNutrients ?? []);
    return per100g ? { fdcId: food.fdcId, description: food.description, per100g } : null;
  }

  return {
    async search(query) {
      const url =
        `${BASE}/foods/search?query=${encodeURIComponent(query)}` +
        `&dataType=Foundation,SR%20Legacy&pageSize=5&api_key=${key}`;
      const res = await request(url);
      if (!res.ok) throw new UsdaUnavailableError(`USDA answered ${res.status}.`);
      const body = (await readJson(res)) as { foods?: SearchFood[] };
      return (body.foods ?? []).flatMap((f) => {
        const c = toCandidate(f);
        return c ? [c] : [];
      });
    },

    async get(fdcId) {
      const res = await request(`${BASE}/food/${fdcId}?api_key=${key}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new UsdaUnavailableError(`USDA answered ${res.status}.`);
      return toCandidate((await readJson(res)) as SearchFood);
    },
  };
}
