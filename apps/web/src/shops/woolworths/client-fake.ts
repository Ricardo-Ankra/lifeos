import { parseCategoryState, parsePackSize, parseProductState, type ParsedProduct } from './parse';
import { ShopBlockedError, type ShopClient } from './client';
import chickenFixture from './fixtures/woolworths-category-chicken-state.json';
import eggsFixture from './fixtures/woolworths-category-eggs-state.json';
import oatsFixture from './fixtures/woolworths-category-state.json';
import productFixture from './fixtures/woolworths-product-state.json';
import promotionsFixture from './fixtures/woolworths-category-promotions-state.json';

const OATS_ID = '6009101343263';

const CATEGORY_PATHS = [
  '/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats',
  '/browse/food-south-africa/milk-dairy-eggs/eggs',
  '/browse/food-south-africa/meat-poultry-fish/poultry',
  '/browse/food-south-africa/promotions',
];

function stateOf(response: unknown): unknown {
  return { plpReducer: { data: { response } } };
}

function fixtureFor(path: string): unknown | null {
  if (path.includes('oats')) return oatsFixture;
  if (path.includes('eggs')) return eggsFixture;
  if (path.includes('poultry')) return chickenFixture;
  if (path.includes('promotions')) return promotionsFixture;
  return null;
}

/** Serves the recorded fixtures. `blockAfter` throws ShopBlockedError once that many calls have been made. */
export function createFakeShopClient(opts: { blockAfter?: number } = {}): ShopClient {
  let calls = 0;
  function count(url: string) {
    calls += 1;
    if (opts.blockAfter !== undefined && calls > opts.blockAfter) throw new ShopBlockedError(url, 'status 429');
  }

  return {
    async getCategory(path) {
      count(path);
      const response = fixtureFor(path);
      return response ? parseCategoryState(stateOf(response)) : { products: [], total: 0 };
    },

    async getProduct(pagePath) {
      count(pagePath);
      if (pagePath.includes(`A-${OATS_ID}`)) {
        const info = parseProductState(productFixture);
        if (info) {
          const product: ParsedProduct | null =
            info.priceCents === null
              ? null
              : {
                  shopProductId: info.shopProductId,
                  name: info.name,
                  brand: info.brand,
                  pack: parsePackSize(info.name),
                  priceCents: info.priceCents,
                  perKgCents: null,
                  wasPriceCents: null,
                  onSpecial: false,
                  pagePath: pagePath.startsWith('http') ? new URL(pagePath).pathname : pagePath,
                  imageUrl: null,
                };
          return { shopProductId: info.shopProductId, name: info.name, per100g: info.per100g, product };
        }
      }
      const id = /A-(\d+)\/?$/.exec(pagePath)?.[1] ?? 'unknown';
      const slug = pagePath.split('/').filter(Boolean).slice(-3, -2)[0] ?? 'Product';
      return { shopProductId: id, name: slug.replace(/-/g, ' '), per100g: null, product: null };
    },

    async getFoodCategories() {
      count('food categories');
      return [...CATEGORY_PATHS];
    },
  };
}
