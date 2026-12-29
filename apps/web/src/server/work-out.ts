import type { Db } from '@/db/client';
import type { IngredientKind, IngredientState, NutritionSource } from '@/db/schema';
import { cleanFibre, fibreOrNone } from '@/domain/fibre';
import { sameFood } from '@/domain/food-words';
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
import { MealAiUnavailableError, type ParsedLine, type ParsePurpose, type Resolution, type ResolveItem } from './meal-ai';
import type { MealServices } from './meal-services';
import type { UsdaCandidate } from './usda';

export type WorkedLine = {
  text: string;
  name: string;
  state: IngredientState;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  /** True when no amount was typed and `grams` is a typical serving. */
  amountGuessed: boolean;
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
  /** Usable figures from the parse, for when no USDA food fits. */
  estimate: Per100g | null;
  candidates: UsdaCandidate[];
};

function usableEstimate(e: Per100g | null | undefined): Per100g | null {
  if (!e || per100gProblem(e) !== null) return null;
  return { kcal: e.kcal, proteinG: e.proteinG, carbsG: e.carbsG, fatG: e.fatG, fibreG: cleanFibre(e.fibreG) };
}

function cleanGrams(g: number | null | undefined): number | null {
  return typeof g === 'number' && Number.isFinite(g) && g > 0 && g <= MAX_GRAMS ? g : null;
}

/**
 * The AI's pick of a saved food, but only when it is the same food. The AI also picks near ones, such
 * as "Chicken" for "chicken breast", which would give the line the wrong nutrition and shopping.
 */
function savedMatch(line: ParsedLine, row: IngredientRow | undefined): IngredientRow | null {
  if (!row || !sameFood(line.name, row.name)) return null;
  const states = [line.state, row.state];
  return states.includes('raw') && states.includes('cooked') ? null : row;
}

function worked(line: ParsedLine, keptGrams: number | null, row: IngredientRow | null): WorkedLine {
  const grams = cleanGrams(keptGrams ?? line.grams);
  return {
    text: line.text,
    name: line.name,
    state: line.state,
    quantity: line.quantity,
    unit: line.unit,
    grams,
    amountGuessed: grams !== null && keptGrams === null && line.amountGuessed === true,
    ingredient: row ? { id: row.id, name: row.name, source: row.source, per100g: per100gOf(row) } : null,
  };
}

/**
 * Asks the AI to match foods to USDA. A food whose parse already carries figures needs no answer
 * when USDA has nothing for it, and can do without one when the AI is down.
 */
async function resolveGroups(services: MealServices, groups: Group[]): Promise<Resolution[]> {
  const open = groups.filter((g) => g.candidates.length > 0 || !g.estimate);
  if (open.length === 0) return [];
  const items: ResolveItem[] = open.map((g) => ({
    key: g.key,
    name: g.name,
    state: g.state,
    kind: g.kind,
    candidates: g.candidates.map((c) => ({ fdcId: c.fdcId, description: c.description })),
  }));
  try {
    return await services.ai.resolve(items);
  } catch (err) {
    if (err instanceof MealAiUnavailableError && open.every((g) => g.estimate)) return [];
    throw err;
  }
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
  purpose: ParsePurpose = 'recipe',
): Promise<WorkedLine[]> {
  const input = text.trim();
  if (input.length === 0 || input.length > MAX_TEXT) {
    throw new ValidationError({ text: `Enter between 1 and ${MAX_TEXT.toLocaleString('en-ZA')} characters.` });
  }
  const refs = await listSavedRefs(db, userId);
  const refIds = new Set(refs.map((r) => r.id));
  const parsed = await services.ai.parse(input, refs, purpose);
  if (parsed.length === 0) throw new ValidationError({ text: "Couldn't find any ingredients in that." });
  if (parsed.length > MAX_LINES) throw new ValidationError({ text: 'Keep it to 40 ingredients.' });
  return workOutLines(db, userId, parsed, services, refIds, kept);
}

/** Matches parsed lines to saved foods, USDA or estimates, and saves the new foods. */
export async function workOutLines(
  db: Db,
  userId: string,
  parsed: ParsedLine[],
  services: MealServices,
  refIds: Set<string>,
  kept: Kept = new Map(),
): Promise<WorkedLine[]> {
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
      // Label foods are saved as 'na', and the AI often calls a typed packaged food 'raw'.
      const exact = await findByName(db, userId, name, line.state);
      // Only a raw line takes a packaged 'na' row: label figures are as bought, so a cooked line must not.
      const naRow = !exact && line.state === 'raw' ? await findByName(db, userId, name, 'na') : null;
      const asNa = naRow && naRow.kind === 'packaged' ? naRow : null;
      matched[i] = exact ?? asNa ?? savedMatch(line, saved);
      if (!matched[i]) {
        const key = `${normaliseName(name)}|${line.state}`;
        let group = groups.get(key);
        if (!group) {
          group = {
            key: groups.size,
            name,
            state: line.state,
            kind: line.kind,
            search: line.search,
            estimate: usableEstimate(line.estimate),
            candidates: [],
          };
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
  const resolutions = await resolveGroups(services, newGroups);
  const created = new Map<number, IngredientRow>();
  for (const group of newGroups) {
    const answer = resolutions.find((r) => r.key === group.key);
    const candidate = answer && group.candidates.find((c) => c.fdcId === answer.fdcId);
    const base = { name: group.name, state: group.state, kind: group.kind };
    if (candidate) {
      const { fdcId: usdaFdcId } = candidate;
      // Where USDA gives no fibre, the AI may say the food has none, never how much it has.
      const per100g = {
        ...candidate.per100g,
        fibreG: fibreOrNone(candidate.per100g.fibreG, group.estimate?.fibreG),
      };
      created.set(group.key, await createIngredient(db, userId, { ...base, per100g, source: 'usda', usdaFdcId }));
      continue;
    }
    const per100g = usableEstimate(answer?.estimate) ?? group.estimate;
    if (per100g) created.set(group.key, await createIngredient(db, userId, { ...base, per100g, source: 'estimate' }));
  }

  return parsed.map((line, i) => {
    const row = matched[i] ?? (groupOf[i] ? (created.get(groupOf[i].key) ?? null) : null);
    return worked(line, keptEntries[i]?.grams ?? null, row);
  });
}
