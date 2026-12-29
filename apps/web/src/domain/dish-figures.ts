import type { DishBasis } from '@/db/schema';
import type { Figures, MacroFigures } from './nutrition';

export type ListedFigures = {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fibreG: number | null;
};

export type SettledFigure = {
  figure: Figures;
  basis: 'menu' | 'estimate';
  rejectedKcal: number | null;
};

const MENU_MIN_KCAL = 20;
const MENU_MAX_KCAL = 4000;
const MIN_SHARE_OF_ESTIMATE = 0.7;
const MACRO_TOLERANCE = 0.35;
const MIN_SAVING_KCAL = 30;
const MIN_SHARE_LEFT = 0.2;

/** A comparison key for a restaurant name: no case, accents, apostrophes, punctuation, "the" or "and". */
export function restaurantKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2019\u2018`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word !== '' && word !== 'the' && word !== 'and')
    .join(' ');
}

function keyWords(text: string): string[] {
  return restaurantKey(text).split(' ').filter(Boolean);
}

/** True when every word of the found name appears somewhere in what the owner typed. */
export function sameRestaurant(found: string, typed: string[]): boolean {
  const foundWords = keyWords(found);
  if (foundWords.length === 0) return false;
  const typedWords = new Set(typed.flatMap(keyWords));
  return foundWords.every((word) => typedWords.has(word));
}

/**
 * True when every word typed beyond the found name, such as an area, appears as a whole word in
 * the search results. Otherwise the results may be for another place with a similar name.
 */
export function extraWordsFound(found: string, typed: string, resultsText: string): boolean {
  const foundWords = new Set(keyWords(found));
  const extra = keyWords(typed).filter((word) => !foundWords.has(word));
  if (extra.length === 0) return true;
  const resultWords = new Set(keyWords(resultsText));
  return extra.every((word) => resultWords.has(word));
}

/** True when 4 kcal a gram of protein and carbs and 9 of fat come within 35% of the energy given. */
export function macrosAgree(figure: MacroFigures): boolean {
  const fromMacros = 4 * figure.proteinG + 4 * figure.carbsG + 9 * figure.fatG;
  return Math.abs(fromMacros - figure.kcal) <= MACRO_TOLERANCE * figure.kcal;
}

function menuFigureFails(listed: ListedFigures, estimate: Figures): boolean {
  if (listed.kcal < MENU_MIN_KCAL || listed.kcal > MENU_MAX_KCAL) return true;
  if (listed.kcal < MIN_SHARE_OF_ESTIMATE * estimate.kcal) return true;
  const { kcal, proteinG, carbsG, fatG } = listed;
  if (proteinG !== null && carbsG !== null && fatG !== null) {
    if (!macrosAgree({ kcal, proteinG, carbsG, fatG })) return true;
  }
  return false;
}

/**
 * The figures given, with each gap filled from the base scaled to the same energy. Fibre that
 * neither knows stays not known.
 */
function fillGaps(listed: ListedFigures, base: Figures): Figures {
  const factor = base.kcal > 0 ? listed.kcal / base.kcal : 1;
  const baseFibre = base.fibreG === null ? null : base.fibreG * factor;
  return {
    kcal: listed.kcal,
    proteinG: listed.proteinG ?? base.proteinG * factor,
    carbsG: listed.carbsG ?? base.carbsG * factor,
    fatG: listed.fatG ?? base.fatG * factor,
    fibreG: listed.fibreG ?? baseFibre,
  };
}

/**
 * Decide, per dish, whether to trust the menu's figure or the estimate. When half or
 * more of the listed figures fail, the menu is read in a different unit or is wrong
 * as a whole, so none of its figures are used.
 */
export function settleMenu(
  dishes: { listed: ListedFigures | null; estimate: Figures }[],
): SettledFigure[] {
  const failed = dishes.map((d) => d.listed !== null && menuFigureFails(d.listed, d.estimate));
  const listedCount = dishes.filter((d) => d.listed !== null).length;
  const failedCount = failed.filter(Boolean).length;
  const useNone = listedCount > 0 && failedCount * 2 >= listedCount;

  return dishes.map((dish, i) => {
    if (dish.listed === null) {
      return { figure: dish.estimate, basis: 'estimate', rejectedKcal: null };
    }
    if (useNone || failed[i]) {
      return { figure: dish.estimate, basis: 'estimate', rejectedKcal: dish.listed.kcal };
    }
    return { figure: fillGaps(dish.listed, dish.estimate), basis: 'menu', rejectedKcal: null };
  });
}

/** The owner's typed figure; a blank macro is the old one scaled by the new kcal over the old. */
export function correctedFigure(before: Figures, typed: ListedFigures): Figures {
  return fillGaps(typed, before);
}

/**
 * A dish with something left off. Null when the saving is too small or leaves too little of the
 * dish. Its fibre is known only when both the dish's and the saving's are.
 */
export function lighterFigure(figure: Figures, saves: Figures): Figures | null {
  if (saves.kcal < MIN_SAVING_KCAL) return null;
  const kcal = figure.kcal - saves.kcal;
  if (kcal < MIN_SHARE_LEFT * figure.kcal) return null;
  return {
    kcal,
    proteinG: Math.max(0, figure.proteinG - saves.proteinG),
    carbsG: Math.max(0, figure.carbsG - saves.carbsG),
    fatG: Math.max(0, figure.fatG - saves.fatG),
    fibreG: figure.fibreG === null || saves.fibreG === null ? null : Math.max(0, figure.fibreG - saves.fibreG),
  };
}

/** The address when it is http or https, otherwise null. */
export function safeSourceUrl(url: string | null): string | null {
  if (url === null) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function dishNote(restaurantName: string, basis: DishBasis, sourceUrl: string | null): string {
  if (basis === 'estimate') return `${restaurantName}. Estimated.`;
  if (basis === 'owner') return `${restaurantName}. Your figure.`;
  const safe = safeSourceUrl(sourceUrl);
  if (safe === null) return `${restaurantName}. Figure from the menu.`;
  const host = new URL(safe).hostname.replace(/^www\./, '');
  return `${restaurantName}. Figure from ${host}.`;
}
