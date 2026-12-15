import type { Db } from '@/db/client';
import type { IngredientKind, IngredientState, NutritionSource } from '@/db/schema';
import { normaliseName, per100gProblem, type Per100g } from '@/domain/nutrition';
import { logUnexpected, ValidationError } from './errors';
import {
  createIngredient,
  findByName,
  getIngredients,
  listSavedRefs,
  per100gOf,
  type IngredientRow,
} from './ingredients';
import type { ParsedLine, ResolveItem } from './meal-ai';
import type { MealServices } from './meal-services';
import type { UsdaCandidate } from './usda';

export type WorkedLine = {
  text: string;
  name: string;
  state: IngredientState;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  ingredient: { id: string; name: string; source: NutritionSource; per100g: Per100g } | null;
};

export type Kept = Map<string, { grams: number | null; ingredientId: string | null }>;

const MAX_TEXT = 2000;
const MAX_LINES = 40;
const MAX_GRAMS = 5000;
const MAX_NAME = 200;

type Group = {
  key: number;
  name: string;
  state: IngredientState;
  kind: IngredientKind;
  search: string | null;
  candidates: UsdaCandidate[];
};

function cleanGrams(g: number | null | undefined): number | null {
  return typeof g === 'number' && Number.isFinite(g) && g > 0 && g <= MAX_GRAMS ? g : null;
}

function worked(line: ParsedLine, grams: number | null, row: IngredientRow | null): WorkedLine {
  return {
    text: line.text,
    name: line.name,
    state: line.state,
    quantity: line.quantity,
    unit: line.unit,
    grams,
    ingredient: row ? { id: row.id, name: row.name, source: row.source, per100g: per100gOf(row) } : null,
  };
}

async function searchCandidates(services: MealServices, group: Group): Promise<UsdaCandidate[]> {
  if (group.kind !== 'generic' || !services.usda) return [];
  try {
    const found = await services.usda.search(group.search?.trim() || group.name);
    return found.filter((c) => per100gProblem(c.per100g) === null);
  } catch (err) {
    logUnexpected('USDA search', err);
    return [];
  }
}

export async function workOut(
  db: Db,
  userId: string,
  text: string,
  services: MealServices,
  kept: Kept = new Map(),
): Promise<WorkedLine[]> {
  const input = text.trim();
  if (input.length === 0 || input.length > MAX_TEXT) {
    throw new ValidationError({ text: `Enter between 1 and ${MAX_TEXT.toLocaleString('en-ZA')} characters.` });
  }
  const refs = await listSavedRefs(db, userId);
  const refIds = new Set(refs.map((r) => r.id));
  const parsed = await services.ai.parse(input, refs);
  if (parsed.length === 0) throw new ValidationError({ text: "Couldn't find any ingredients in that." });
  if (parsed.length > MAX_LINES) throw new ValidationError({ text: 'Keep it to 40 ingredients.' });

  const keptEntries = parsed.map((l) => kept.get(normaliseName(l.text)));
  const wantedIds = [
    ...keptEntries.flatMap((k) => (k?.ingredientId ? [k.ingredientId] : [])),
    ...parsed.flatMap((l) => (l.savedId && refIds.has(l.savedId) ? [l.savedId] : [])),
  ];
  const byId = await getIngredients(db, userId, wantedIds);

  // Pass 1: match each line to an existing ingredient or put it in a group of new foods.
  const matched: (IngredientRow | null)[] = [];
  const groupOf: (Group | null)[] = [];
  const groups = new Map<string, Group>();
  for (const [i, line] of parsed.entries()) {
    const keptEntry = keptEntries[i];
    const name = line.name.trim().slice(0, MAX_NAME);
    matched.push(null);
    groupOf.push(null);
    // A kept line with an ingredient stays as the owner left it. One without is worked out again,
    // so "Work it out" retries a line that needed fixing; any grams the owner gave it still win.
    const keptRow = keptEntry?.ingredientId ? byId.get(keptEntry.ingredientId) : undefined;
    if (keptRow) {
      matched[i] = keptRow;
    } else if (normaliseName(name)) {
      const saved = line.savedId && refIds.has(line.savedId) ? byId.get(line.savedId) : undefined;
      matched[i] = saved ?? (await findByName(db, userId, name, line.state));
      if (!matched[i]) {
        const key = `${normaliseName(name)}|${line.state}`;
        let group = groups.get(key);
        if (!group) {
          group = { key: groups.size, name, state: line.state, kind: line.kind, search: line.search, candidates: [] };
          groups.set(key, group);
        }
        groupOf[i] = group;
      }
    }
  }

  // Pass 2: look up and resolve the new foods. Nothing is written until both succeed.
  const newGroups = [...groups.values()];
  await Promise.all(
    newGroups.map(async (g) => {
      g.candidates = await searchCandidates(services, g);
    }),
  );
  const created = new Map<number, IngredientRow>();
  if (newGroups.length > 0) {
    const items: ResolveItem[] = newGroups.map((g) => ({
      key: g.key,
      name: g.name,
      state: g.state,
      kind: g.kind,
      candidates: g.candidates.map((c) => ({ fdcId: c.fdcId, description: c.description })),
    }));
    const resolutions = await services.ai.resolve(items);
    const seen = new Set<number>();
    for (const r of resolutions) {
      const group = newGroups.find((g) => g.key === r.key);
      if (!group || seen.has(r.key)) continue;
      seen.add(r.key);
      const candidate = r.fdcId === null ? undefined : group.candidates.find((c) => c.fdcId === r.fdcId);
      const base = { name: group.name, state: group.state, kind: group.kind };
      if (candidate) {
        created.set(
          group.key,
          await createIngredient(db, userId, {
            ...base,
            per100g: candidate.per100g,
            source: 'usda',
            usdaFdcId: candidate.fdcId,
          }),
        );
      } else if (r.estimate && per100gProblem(r.estimate) === null) {
        const { kcal, proteinG, carbsG, fatG } = r.estimate;
        created.set(
          group.key,
          await createIngredient(db, userId, { ...base, per100g: { kcal, proteinG, carbsG, fatG }, source: 'estimate' }),
        );
      }
    }
  }

  return parsed.map((line, i) => {
    const row = matched[i] ?? (groupOf[i] ? (created.get(groupOf[i].key) ?? null) : null);
    const grams = cleanGrams(keptEntries[i]?.grams ?? line.grams);
    return worked(line, grams, row);
  });
}
