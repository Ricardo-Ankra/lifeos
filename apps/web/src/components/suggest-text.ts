import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import type { Nutrition } from '@/domain/nutrition';
import type { Aim } from '@/domain/suggest';
import type { InsteadChoice } from '@/server/suggest';

const grams = (g: number) => `${Math.max(0, Math.round(g))} g`;

/** The header over the suggestions: what is left to fill. */
export function aimText(aim: Aim, unit: EnergyUnit): string {
  return `For ${formatEnergy(Math.max(0, aim.kcalCeiling), unit)} · ${grams(aim.proteinG)} protein · ${grams(aim.fatG)} fat · ${grams(aim.carbsG)} carbs left`;
}

/** What one suggestion adds up to. */
export function totalsText(total: Nutrition, unit: EnergyUnit): string {
  return `${formatEnergy(total.kcal, unit)} · P ${grams(total.proteinG)} · F ${grams(total.fatG)} · C ${grams(total.carbsG)}`;
}

const SAVED_NONE = 'None of your saved food fits what’s left.';
const AI_NONE = 'The AI had no ideas that fit. Try again later.';

/** The notes under the cards when a source gave none: one line per source, so each says whose answer it is. */
export function noFitNotes(cards: { ai: boolean }[], aiAsked: boolean): string[] {
  return [
    ...(cards.some((c) => !c.ai) ? [] : [SAVED_NONE]),
    ...(aiAsked && !cards.some((c) => c.ai) ? [AI_NONE] : []),
  ];
}

const slotName = (c: InsteadChoice) => c.slot;

/** The radio label for suggesting in place of a planned meal. */
export function insteadLabel(c: InsteadChoice): string {
  return `Instead of your ${slotName(c)}: ${c.name}`;
}

/** What the logged note adds when a planned meal was replaced. */
export function insteadNote(c: InsteadChoice): string {
  return `Instead of your ${slotName(c)}.`;
}
