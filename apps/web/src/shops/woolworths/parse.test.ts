import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AISLES,
  aisleOf,
  extractInitialState,
  parseCategoryState,
  parseFoodSitemap,
  parsePackSize,
  parseProductState,
} from './parse';

// Fixtures are edited in place by tests, so they are deliberately loose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fixture(name: string): any {
  return JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
}
function categoryState(name: string): unknown {
  return { plpReducer: { data: { response: fixture(name) } } };
}
function byName(state: unknown, description: string) {
  const p = parseCategoryState(state).products.find((x) => x.name === description);
  if (!p) throw new Error(`missing ${description}`);
  return p;
}

describe('extractInitialState', () => {
  it('extracts the state', () => {
    const html = '<html><script>window.__INITIAL_STATE__ = {"a":1};</script></html>';
    expect(extractInitialState(html)).toEqual({ a: 1 });
  });

  it('returns null for a page without it or with broken JSON', () => {
    expect(extractInitialState('<html>nothing</html>')).toBeNull();
    expect(extractInitialState('<script>window.__INITIAL_STATE__ = {oops;</script>')).toBeNull();
  });

  it('copes with braces inside strings', () => {
    const html = '<script>window.__INITIAL_STATE__ = {"a":"x}{y","b":[1,2]};window.other = 1;</script>';
    expect(extractInitialState(html)).toEqual({ a: 'x}{y', b: [1, 2] });
  });
});

describe('parseCategoryState', () => {
  it('parses the oats category', () => {
    const { products, total } = parseCategoryState(categoryState('woolworths-category-state.json'));
    expect(total).toBe(36);
    expect(products).toHaveLength(8);
    const oats = byName(categoryState('woolworths-category-state.json'), 'Rolled Oats 1 kg');
    expect(oats.shopProductId).toBe('6009101343263');
    expect(oats.priceCents).toBe(4799);
    expect(oats.onSpecial).toBe(false);
    expect(oats.pack).toEqual({ amount: 1000, unit: 'g', soldByWeight: false });
    expect(oats.pagePath.startsWith('/prod/Food/Pantry/')).toBe(true);
    expect(oats.brand).toBe('Woolies Brands');
  });

  it('parses products sold by weight', () => {
    const state = categoryState('woolworths-category-chicken-state.json');
    const fillets = byName(state, 'Skinless Chicken Breast Fillets Avg 900 g');
    expect(fillets.priceCents).toBe(12554);
    expect(fillets.perKgCents).toBe(13499);
    expect(fillets.pack).toEqual({ amount: 900, unit: 'g', soldByWeight: true });
    const portions = parseCategoryState(state).products.find((p) => p.name.includes('Avg 1.8 kg'));
    expect(portions?.priceCents).toBe(23788);
    expect(portions?.pack).toEqual({ amount: 1800, unit: 'g', soldByWeight: true });
  });

  it('parses count packs', () => {
    const state = categoryState('woolworths-category-eggs-state.json');
    expect(byName(state, 'Free Range Large Chilled Eggs 18 pk').pack).toEqual({
      amount: 18,
      unit: 'each',
      soldByWeight: false,
    });
    expect(byName(state, 'Free Range Large Chilled Eggs 2 x 18 pk').pack?.amount).toBe(36);
  });

  it('a was-price marks a special', () => {
    const raw = fixture('woolworths-category-state.json');
    raw.results[0].data.p10_wp = 59.99;
    const p = parseCategoryState({ plpReducer: { data: { response: raw } } }).products[0];
    expect(p.wasPriceCents).toBe(5999);
    expect(p.onSpecial).toBe(true);
  });

  it('uses the p10 field, not p30 or p60', () => {
    const raw = fixture('woolworths-category-chicken-state.json');
    raw.results[0].data.p10 = 100;
    raw.results[0].data.p30 = 111;
    raw.results[0].data.p60 = 122;
    const p = parseCategoryState({ plpReducer: { data: { response: raw } } }).products[0];
    expect(p.priceCents).toBe(10000);
  });

  it('skips a result without a link', () => {
    const raw = fixture('woolworths-category-state.json');
    delete raw.results[0].data.url;
    const parsed = parseCategoryState({ plpReducer: { data: { response: raw } } });
    expect(parsed.products).toHaveLength(7);
    expect(parsed.products.every((p) => p.pagePath.startsWith('/prod/'))).toBe(true);
  });

  it('skips products without an id or description and survives junk', () => {
    const raw = fixture('woolworths-category-state.json');
    delete raw.results[0].data.id;
    delete raw.results[1].data.description;
    const parsed = parseCategoryState({ plpReducer: { data: { response: raw } } });
    expect(parsed.products).toHaveLength(6);
    expect(parseCategoryState(null)).toEqual({ products: [], total: 0 });
    expect(parseCategoryState({ plpReducer: 5 })).toEqual({ products: [], total: 0 });
  });
});

describe('parsePackSize', () => {
  it.each([
    ['Oats 500 g', { amount: 500, unit: 'g', soldByWeight: false }],
    ['Flour 1.5 kg', { amount: 1500, unit: 'g', soldByWeight: false }],
    ['Cola 6 x 330 ml', { amount: 1980, unit: 'ml', soldByWeight: false }],
    ['Milk 2 L', { amount: 2000, unit: 'ml', soldByWeight: false }],
    ['Rolls 12 pk', { amount: 12, unit: 'each', soldByWeight: false }],
    ['Chicken Avg 450 g', { amount: 450, unit: 'g', soldByWeight: true }],
    ['Free Range Liquid Egg Whites 1 L', { amount: 1000, unit: 'ml', soldByWeight: false }],
    ['Rosa Tomatoes', null],
  ])('%s', (name, expected) => {
    expect(parsePackSize(name)).toEqual(expected);
  });
});

describe('parseProductState', () => {
  it('parses the product nutrition and price', () => {
    const p = parseProductState(fixture('woolworths-product-state.json'));
    expect(p?.shopProductId).toBe('6009101343263');
    expect(p?.name).toBe('Rolled Oats 1 kg');
    expect(p?.brand).toBe('Woolies Brands');
    expect(p?.priceCents).toBe(4799);
    expect(p?.per100g?.kcal).toBeCloseTo(365.9, 1);
    expect(p?.per100g?.proteinG).toBe(12.7);
    expect(p?.per100g?.carbsG).toBe(55);
    expect(p?.per100g?.fatG).toBe(7.8);
    expect(p?.per100g?.fibreG).toBe(10.7);
  });

  it('gives null nutrition when a row is missing', () => {
    const raw = fixture('woolworths-product-state.json');
    raw.pdp.productInfo.multiAttributes = raw.pdp.productInfo.multiAttributes.filter(
      (m: { text?: string }) => m.text !== 'Total fat',
    );
    expect(parseProductState(raw)?.per100g).toBeNull();
  });

  it('gives a null brand without a Brands attribute', () => {
    const raw = fixture('woolworths-product-state.json');
    raw.pdp.productInfo.productAttributes = [];
    expect(parseProductState(raw)?.brand).toBeNull();
  });

  it('counts "<3" as 3', () => {
    const raw = fixture('woolworths-product-state.json');
    const fat = raw.pdp.productInfo.multiAttributes.find((m: { text?: string }) => m.text === 'Total fat');
    fat.element1 = '<1';
    expect(parseProductState(raw)?.per100g?.fatG).toBe(1);
  });

  it('uses the first sorted price list when the lists disagree', () => {
    const raw = fixture('woolworths-product-state.json');
    const prices = raw.pdp.productPrices['6009101343263'];
    prices.plist3620006.skuPrices['6009101343263'].SalePrice = 50.5;
    prices.plist3620008.skuPrices['6009101343263'].SalePrice = 51;
    expect(parseProductState(raw)?.priceCents).toBe(5050);
  });

  it('gives a null price without productPrices', () => {
    const raw = fixture('woolworths-product-state.json');
    delete raw.pdp.productPrices;
    expect(parseProductState(raw)?.priceCents).toBeNull();
  });

  it('returns null for an unusable state', () => {
    expect(parseProductState({})).toBeNull();
  });
});

describe('fibre on a product page', () => {
  it('gives a page without a fibre row its other figures', () => {
    const raw = fixture('woolworths-product-state.json');
    raw.pdp.productInfo.multiAttributes = raw.pdp.productInfo.multiAttributes.filter(
      (m: { text?: string }) => m.text !== 'Dietary fibre#',
    );
    expect(parseProductState(raw)?.per100g).toMatchObject({ proteinG: 12.7, fibreG: null });
  });
});

describe('aisles', () => {
  it('maps a category path to an aisle name', () => {
    expect(aisleOf('/browse/food-south-africa/milk-dairy-eggs/eggs')).toBe('Dairy and eggs');
    expect(aisleOf('/browse/food-south-africa/promotions-specials')).toBe('Other');
    expect(aisleOf(null)).toBe('Other');
    expect(AISLES[AISLES.length - 1]).toBe('Other');
    expect(AISLES).toHaveLength(11);
  });

  it('keeps only aisle paths from the sitemap', () => {
    const xml = `<?xml version="1.0"?><urlset>
      <url><loc>https://www.woolworths.co.za/browse/food-south-africa/pantry/breakfast-cereals-bars</loc></url>
      <url><loc>https://www.woolworths.co.za/browse/food-south-africa/promotions-specials</loc></url>
      <url><loc>https://www.woolworths.co.za/browse/food-south-africa/frozen-food/frozen-veg</loc></url>
    </urlset>`;
    expect(parseFoodSitemap(xml)).toEqual([
      '/browse/food-south-africa/pantry/breakfast-cereals-bars',
      '/browse/food-south-africa/frozen-food/frozen-veg',
    ]);
  });
});
