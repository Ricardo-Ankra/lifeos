import type { NutritionSource } from '@/db/schema';
import type { Nutrition } from './nutrition';

export const MAX_FIBRE_PER_100G = 100;
export const FIBRE_PER_100G_MESSAGE = `Fibre per 100 g must be between 0 and ${MAX_FIBRE_PER_100G} g.`;

/** Calories without a fibre figure that a whole day may have before it counts as partly known: a coffee or two. */
const SMALL_GAP_KCAL = 25;
/** Scaling a total leaves floating point dust, so calories this close are the same calories. */
const SAME_KCAL = 0.01;

/** A figure from an automatic source: the number when it is from 0 to `max`, else null. */
export function cleanFibre(g: unknown, max = MAX_FIBRE_PER_100G): number | null {
  return typeof g === 'number' && Number.isFinite(g) && g >= 0 && g <= max ? g : null;
}

/**
 * The none rule. Sources leave fibre out for food that has none, such as meat and milk. The AI may
 * say such a food has none; it may never put any other number on it.
 */
export function fibreOrNone(found: number | null, aiSays: number | null | undefined): number | null {
  return found ?? (aiSays === 0 ? 0 : null);
}

/** What fibre needs of a total. */
export type TotalFibre = Pick<Nutrition, 'kcal' | 'fibreG' | 'fibreUnknownKcal'>;
export type FibreState = 'complete' | 'partly' | 'unknown';

export function fibreState(n: TotalFibre): FibreState {
  if (n.fibreUnknownKcal <= 0) return 'complete';
  return n.fibreG === 0 && n.fibreUnknownKcal >= n.kcal - SAME_KCAL ? 'unknown' : 'partly';
}

/** The same day with 25 kcal or less of unknown food ignored. */
export function withoutSmallGap<T extends TotalFibre>(day: T): T {
  return day.fibreUnknownKcal > 0 && day.fibreUnknownKcal <= SMALL_GAP_KCAL ? { ...day, fibreUnknownKcal: 0 } : day;
}

/** As stored on an entry: null means the whole entry is not known. */
export type StoredFibre = { fibreG: number | null; fibreUnknownKcal: number };

export function storedFibre(total: TotalFibre): StoredFibre {
  if (fibreState(total) === 'unknown') return { fibreG: null, fibreUnknownKcal: 0 };
  return { fibreG: total.fibreG, fibreUnknownKcal: total.fibreUnknownKcal };
}

export function totalFibre(row: StoredFibre & { kcal: number }): { fibreG: number; fibreUnknownKcal: number } {
  if (row.fibreG === null) return { fibreG: 0, fibreUnknownKcal: row.kcal };
  return { fibreG: row.fibreG, fibreUnknownKcal: row.fibreUnknownKcal };
}

/** What is wrong with a typed figure per 100 g, or null. A blank or missing box is fine. */
export function fibreProblem(g: number | null | undefined): string | null {
  return g === null || g === undefined || cleanFibre(g) !== null ? null : FIBRE_PER_100G_MESSAGE;
}

/** True when a typed figure is the stored one as its box shows it, to one decimal. */
export function sameAsShown(stored: number | null, typed: number): boolean {
  return stored !== null && (typed === stored || typed === Math.round(stored * 10) / 10);
}

/**
 * Fibre to save from a label over the food already there. A blank box never wipes a figure, so a
 * rescan of a pack without a fibre row is safe. An estimate above 0 goes with the estimate it was part of.
 */
export function fibreToSave(
  existing: { source: NutritionSource; fibreG: number | null } | null,
  typed: number | null | undefined,
): number | null {
  if (!existing) return typed ?? null;
  if (typed !== null && typed !== undefined) return sameAsShown(existing.fibreG, typed) ? existing.fibreG : typed;
  return existing.source === 'estimate' && existing.fibreG !== 0 ? null : existing.fibreG;
}

/**
 * An entry's fibre after its total was edited by hand. An untouched box, or a form without one, keeps
 * what was known and not known, though never more calories not known than the entry now has. A figure
 * the owner types is the whole entry's fibre, and a cleared box means not known.
 */
export function editedFibre(before: StoredFibre, typed: number | null | undefined, kcal: number): StoredFibre {
  if (typed === null) return { fibreG: null, fibreUnknownKcal: 0 };
  if (typed === undefined || sameAsShown(before.fibreG, typed)) {
    return { fibreG: before.fibreG, fibreUnknownKcal: Math.min(before.fibreUnknownKcal, kcal) };
  }
  return { fibreG: typed, fibreUnknownKcal: 0 };
}
