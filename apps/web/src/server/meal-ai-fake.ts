import { normaliseName } from '@/domain/nutrition';
import type { LabelReading, MealAi, ParsedLine } from './meal-ai';

const WITH_UNIT = /^(\d+(?:\.\d+)?)\s*(g|ml)\s+(.+)$/;
const WITH_COUNT = /^(\d+(?:\.\d+)?)\s+(.+)$/;

const TEST_LABEL: LabelReading = {
  name: 'Test muesli',
  energy: { value: 1630, unit: 'kj' },
  proteinG: 10,
  carbsG: 60,
  fatG: 8,
  basis: 'per100g',
  servingG: 45,
  servingName: '1 bowl',
};

/** Deterministic stand-in for the Gateway AI, used in development and tests. */
export function createFakeMealAi(): MealAi {
  const ai: MealAi = {
    async parse(text, saved, purpose = 'recipe') {
      const fragments = text
        .split(/[,\n]/)
        .map((f) => f.trim())
        .filter((f) => f.length > 0);
      return fragments.map((fragment): ParsedLine => {
        let name = fragment;
        let grams: number | null = null;
        let quantity: number | null = null;
        let unit: string | null = null;
        const withUnit = WITH_UNIT.exec(fragment);
        const withCount = withUnit ? null : WITH_COUNT.exec(fragment);
        if (withUnit) {
          quantity = Number(withUnit[1]);
          unit = withUnit[2];
          grams = quantity;
          name = withUnit[3];
        } else if (withCount) {
          quantity = Number(withCount[1]);
          grams = quantity * 50;
          name = withCount[2];
        }
        const amountGuessed = grams === null && purpose === 'eaten';
        if (amountGuessed) grams = 100;
        const lower = name.toLowerCase();
        const state = lower.includes('cooked') ? 'cooked' : 'raw';
        const kind = /sauce|wrap|yoghurt/.test(lower) ? 'packaged' : 'generic';
        const match = saved.find((s) => normaliseName(s.name) === normaliseName(name) && s.state === state);
        return {
          text: fragment,
          name,
          state,
          quantity,
          unit,
          grams,
          amountGuessed,
          kind,
          savedId: match?.id ?? null,
          search: name,
        };
      });
    },
    async resolve(items) {
      return items.map((item) => {
        const first = item.candidates[0];
        return first
          ? { key: item.key, fdcId: first.fdcId, estimate: null }
          : { key: item.key, fdcId: null, estimate: { kcal: 250, proteinG: 5, carbsG: 40, fatG: 8 } };
      });
    },
    async readPhoto(_photo, note, saved, purpose = 'log') {
      const text = note?.trim() ?? '';
      const lower = text.toLowerCase();
      if (lower.includes('per serving')) {
        return { kind: 'label', label: { ...TEST_LABEL, basis: 'perServing', servingG: null, servingName: null } };
      }
      if (purpose === 'label' && !lower.includes('nothing')) return { kind: 'label', label: TEST_LABEL };
      if (lower.includes('label')) return { kind: 'label', label: TEST_LABEL };
      if (lower.includes('nothing')) return { kind: 'none' };
      return { kind: 'meal', lines: await ai.parse(text || '2 egg, 50 g bread', saved, 'eaten') };
    },
  };
  return ai;
}
