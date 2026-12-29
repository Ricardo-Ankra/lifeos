import { z } from 'zod';
import { kjToKcal } from '@/domain/energy';
import { cleanFibre } from '@/domain/fibre';
import type { Per100g } from '@/domain/nutrition';

export const WOOLWORTHS_PRICE_FIELD = 'p10';

export type PackSize = { amount: number; unit: 'g' | 'ml' | 'each'; soldByWeight: boolean };

export type ParsedProduct = {
  shopProductId: string;
  name: string;
  brand: string | null;
  pack: PackSize | null;
  priceCents: number | null;
  perKgCents: number | null;
  wasPriceCents: number | null;
  onSpecial: boolean;
  pagePath: string;
  imageUrl: string | null;
  /**
   * True when the source shows the price only, as a product page does: its was-price, special and
   * per-kg say nothing, so the stored ones are kept. Absent or false means they are known.
   */
  detailsUnknown?: boolean;
};

const AISLE_ROWS: readonly (readonly [string, string])[] = [
  ['fruit-vegetables-salads', 'Fruit and veg'],
  ['meat-poultry-fish', 'Meat, poultry and fish'],
  ['milk-dairy-eggs', 'Dairy and eggs'],
  ['bakery', 'Bakery'],
  ['pantry', 'Pantry'],
  ['frozen-food', 'Frozen'],
  ['ready-meals', 'Ready meals'],
  ['deli-entertaining', 'Deli'],
  ['beverages-juices', 'Drinks'],
  ['chocolates-sweets-snacks', 'Snacks and sweets'],
];

export const AISLES: readonly string[] = [...AISLE_ROWS.map(([, name]) => name), 'Other'];

const CATEGORY_PREFIX = '/browse/food-south-africa/';

function aisleSegment(categoryPath: string): string | null {
  if (!categoryPath.startsWith(CATEGORY_PREFIX)) return null;
  const first = categoryPath.slice(CATEGORY_PREFIX.length).split('/')[0] ?? '';
  return AISLE_ROWS.some(([segment]) => segment === first) ? first : null;
}

export function aisleOf(categoryPath: string | null): string {
  if (!categoryPath) return 'Other';
  const segment = aisleSegment(categoryPath);
  return AISLE_ROWS.find(([s]) => s === segment)?.[1] ?? 'Other';
}

export function parseFoodSitemap(xml: string): string[] {
  const paths: string[] = [];
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    let path: string;
    try {
      path = new URL(match[1], 'https://www.woolworths.co.za').pathname;
    } catch {
      continue;
    }
    if (aisleSegment(path) && !paths.includes(path)) paths.push(path);
  }
  return paths;
}

export function extractInitialState(html: string): unknown | null {
  const marker = /window\.__INITIAL_STATE__\s*=\s*/.exec(html);
  if (!marker) return null;
  const start = marker.index + marker[0].length;
  if (html[start] !== '{') return null;
  // Walk the braces, skipping string contents, so trailing script text is ignored.
  let depth = 0;
  let inString = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1)) as unknown;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function parsePackSize(name: string): PackSize | null {
  const m = /(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(kg|g|ml|l|pk)\s*$/i.exec(name.trim());
  if (!m) return null;
  const count = m[1] ? Number(m[1]) : 1;
  const size = Number(m[2]);
  const unit = m[3].toLowerCase();
  const soldByWeight = /\bavg\b/i.test(name);
  let amount: number;
  let packUnit: PackSize['unit'];
  if (unit === 'kg') [amount, packUnit] = [size * 1000, 'g'];
  else if (unit === 'g') [amount, packUnit] = [size, 'g'];
  else if (unit === 'l') [amount, packUnit] = [size * 1000, 'ml'];
  else if (unit === 'ml') [amount, packUnit] = [size, 'ml'];
  else [amount, packUnit] = [size, 'each'];
  amount = Math.round(amount * count * 1000) / 1000;
  if (!(amount > 0)) return null;
  return { amount, unit: packUnit, soldByWeight };
}

const toCents = (rand: number) => Math.round(rand * 100);

function centsField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? toCents(value) : null;
}

const resultSchema = z.object({
  data: z.object({
    id: z.union([z.string(), z.number()]).transform(String),
    description: z.string().min(1),
    brand: z.string().nullish(),
    url: z.string().min(1),
    image_url: z.string().nullish(),
  }).catchall(z.unknown()),
});

const responseSchema = z.object({
  total_num_results: z.number().nullish(),
  results: z.array(z.unknown()).default([]),
});

function dig(value: unknown, ...keys: string[]): unknown {
  let cur = value;
  for (const key of keys) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

export function parseCategoryState(state: unknown): { products: ParsedProduct[]; total: number } {
  const response = responseSchema.safeParse(dig(state, 'plpReducer', 'data', 'response'));
  if (!response.success) return { products: [], total: 0 };
  const products: ParsedProduct[] = [];
  for (const raw of response.data.results) {
    const parsed = resultSchema.safeParse(raw);
    if (!parsed.success) continue;
    const d = parsed.data.data;
    const price = centsField(d[WOOLWORTHS_PRICE_FIELD]);
    const perKg = centsField(d[`${WOOLWORTHS_PRICE_FIELD}_kg`]);
    const was = centsField(d[`${WOOLWORTHS_PRICE_FIELD}_wp`]);
    products.push({
      shopProductId: d.id,
      name: d.description,
      brand: d.brand || null,
      pack: parsePackSize(d.description),
      priceCents: price,
      perKgCents: perKg,
      wasPriceCents: was,
      onSpecial: was !== null,
      pagePath: `/${d.url.replace(/^\//, '')}`,
      imageUrl: d.image_url || null,
    });
  }
  return { products, total: response.data.total_num_results ?? products.length };
}

const attributeSchema = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
  element1: z.union([z.string(), z.number()]).optional(),
  element3: z.string().optional(),
});

const productInfoSchema = z.object({
  productId: z.union([z.string(), z.number()]).transform(String),
  displayName: z.string().min(1),
  productAttributes: z.array(z.unknown()).default([]),
  multiAttributes: z.array(z.unknown()).default([]),
});

function nutrientValue(element1: string | number | undefined): number | null {
  if (element1 === undefined) return null;
  const text = String(element1).trim().replace(/^</, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

function nutritionFrom(rows: unknown[]): Per100g | null {
  const found: Record<'energy' | 'protein' | 'carbs' | 'fat', number | null> = {
    energy: null,
    protein: null,
    carbs: null,
    fat: null,
  };
  // Not every page has a fibre row, so it is not one of the figures a page must have.
  let fibreG: number | null = null;
  for (const raw of rows) {
    const row = attributeSchema.safeParse(raw);
    if (!row.success || row.data.type !== 'NUTRITIONAL') continue;
    const label = (row.data.text ?? '').trim().toLowerCase();
    const value = nutrientValue(row.data.element1);
    if (value === null) continue;
    if (label === 'energy') {
      const unit = (row.data.element3 ?? 'kj').trim().toLowerCase();
      found.energy = unit === 'kcal' ? value : kjToKcal(value);
    } else if (label === 'protein') found.protein = value;
    else if (/^(total )?carbohydrates?$/.test(label)) found.carbs = value;
    else if (/^(total )?fat$/.test(label)) found.fat = value;
    // The pages print a note mark after the name: "Dietary fibre#".
    else if (/^dietary fibre[^a-z]*$/.test(label)) fibreG = cleanFibre(value);
  }
  if (found.energy === null || found.protein === null || found.carbs === null || found.fat === null) return null;
  return { kcal: found.energy, proteinG: found.protein, carbsG: found.carbs, fatG: found.fat, fibreG };
}

const brandRowSchema = z.object({
  attributeDisplayName: z.string().optional(),
  attributeValue: z.string().optional(),
});

function brandFrom(rows: unknown[]): string | null {
  for (const raw of rows) {
    const row = brandRowSchema.safeParse(raw);
    if (row.success && row.data.attributeDisplayName === 'Brands' && row.data.attributeValue) {
      return row.data.attributeValue;
    }
  }
  return null;
}

function priceCentsFrom(state: unknown, productId: string): number | null {
  const lists = dig(state, 'pdp', 'productPrices', productId);
  if (typeof lists === 'object' && lists !== null) {
    const values: number[] = [];
    for (const key of Object.keys(lists).sort()) {
      const sale = dig((lists as Record<string, unknown>)[key], 'skuPrices', productId, 'SalePrice');
      const n = typeof sale === 'string' ? Number(sale) : sale;
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) values.push(toCents(n));
    }
    // All lists agreeing gives that value; otherwise the first list in sorted key order wins.
    if (values.length > 0) return values[0];
  }
  return null;
}

/** Returns null when the state carries no usable product info. */
export function parseProductState(state: unknown): {
  shopProductId: string;
  name: string;
  brand: string | null;
  priceCents: number | null;
  per100g: Per100g | null;
} | null /* null: unusable state */ {
  const info = productInfoSchema.safeParse(dig(state, 'pdp', 'productInfo'));
  if (!info.success) return null;
  const d = info.data;
  return {
    shopProductId: d.productId,
    name: d.displayName,
    brand: brandFrom(d.productAttributes),
    priceCents: priceCentsFrom(state, d.productId),
    per100g: nutritionFrom(d.multiAttributes),
  };
}

/**
 * Builds the product a product page yields, or null when the page carries no price. The page's
 * price lists hold a sale price and an empty list price, and no per-kg, so those are unknown.
 */
export function buildProductFromState(
  info: NonNullable<ReturnType<typeof parseProductState>>,
  pagePath: string,
): ParsedProduct | null {
  if (info.priceCents === null) return null;
  return {
    shopProductId: info.shopProductId,
    name: info.name,
    brand: info.brand,
    pack: parsePackSize(info.name),
    priceCents: info.priceCents,
    perKgCents: null,
    wasPriceCents: null,
    onSpecial: false,
    pagePath,
    imageUrl: null,
    detailsUnknown: true,
  };
}
