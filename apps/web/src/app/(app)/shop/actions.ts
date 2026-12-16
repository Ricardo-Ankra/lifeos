'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { EntryState } from '@/components/entry-state';
import { logUnexpected, NotFoundError, ValidationError } from '@/server/errors';
import {
  findCandidates,
  linkProduct,
  productFromLink,
  setPreferredProduct,
  setProductPack,
  typePrice,
  unlinkProduct,
  // Renamed so the hooks lint rule does not take a server call for a React hook.
  useProductNutrition as copyProductNutrition,
  type ProductView,
} from '@/server/shop/catalogue';
import { setBoughtAsIs, setGramsPerItem, setMark, setRawLink, suggestRawYield } from '@/server/shop/list';
import { getShopServices } from '@/server/shop/services';
import { failed, readValues, required, revalidateScreens, succeeded } from '../form-fields';

const SOMETHING_WRONG = 'Something went wrong. Try again.';
const GONE = 'That entry no longer exists.';
const NO_LABEL_MESSAGE = 'This product has no label values.';
// useProductNutrition throws this when the product has no nutrition table.
const NO_LABEL_VALUES = new NotFoundError('Nutrition');

export type ShopResult = { error?: string };
export type CandidatesResult = { products: ProductView[]; unavailable: boolean; error?: string };
export type LinkState = EntryState & { product: ProductView | null };

/** A refusal for a form: the server's own message, or a plain one after logging the surprise. */
function refused(previous: EntryState, err: unknown, values: Record<string, string>, what: string): EntryState {
  if (err instanceof ValidationError || err instanceof NotFoundError) return failed(previous, err, values);
  logUnexpected(what, err);
  return { errors: { form: SOMETHING_WRONG }, values, saved: previous.saved };
}

/** Runs one change from a button and says what went wrong, if anything. */
async function shopChange(what: string, change: (userId: string) => Promise<unknown>): Promise<ShopResult> {
  const { userId } = await requireOwner();
  try {
    await change(userId);
  } catch (err) {
    if (err instanceof ValidationError) return { error: Object.values(err.fields)[0] ?? SOMETHING_WRONG };
    if (err instanceof NotFoundError) {
      revalidateScreens();
      return { error: GONE };
    }
    logUnexpected(what, err);
    return { error: SOMETHING_WRONG };
  }
  revalidateScreens();
  return {};
}

/** Bought or already have, for one ingredient in one week. Only the flags given change. */
export async function setMarkAction(
  weekStart: string,
  ingredientId: string,
  mark: { ticked?: boolean; alreadyHave?: boolean },
): Promise<ShopResult> {
  const change = {
    ...(typeof mark?.ticked === 'boolean' ? { ticked: mark.ticked } : {}),
    ...(typeof mark?.alreadyHave === 'boolean' ? { alreadyHave: mark.alreadyHave } : {}),
  };
  return shopChange('Marking a shopping line', (userId) =>
    setMark(getDb(), userId, weekStart, ingredientId, change, new Date()),
  );
}

/** Woolworths products that could be bought for an ingredient, best matches first. */
export async function findCandidatesAction(ingredientId: string): Promise<CandidatesResult> {
  const { userId } = await requireOwner();
  try {
    return await findCandidates(getDb(), userId, getShopServices(), ingredientId, new Date());
  } catch (err) {
    if (err instanceof ValidationError) {
      return { products: [], unavailable: false, error: Object.values(err.fields)[0] ?? SOMETHING_WRONG };
    }
    if (err instanceof NotFoundError) return { products: [], unavailable: false, error: GONE };
    logUnexpected('Finding products', err);
    return { products: [], unavailable: false, error: SOMETHING_WRONG };
  }
}

/** Fetches the product behind a pasted Woolworths link and offers it for linking. */
export async function productFromLinkAction(previous: LinkState, form: FormData): Promise<LinkState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['link']);
  try {
    const product = await productFromLink(getDb(), userId, getShopServices(), values.link, new Date());
    return { ...succeeded(previous), product };
  } catch (err) {
    return { ...refused(previous, err, values, 'Reading a product link'), product: null };
  }
}

export async function linkProductAction(ingredientId: string, productId: string): Promise<ShopResult> {
  return shopChange('Linking a product', (userId) =>
    linkProduct(getDb(), userId, getShopServices(), ingredientId, productId, new Date()),
  );
}

export async function unlinkProductAction(ingredientId: string, productId: string): Promise<ShopResult> {
  return shopChange('Unlinking a product', (userId) => unlinkProduct(getDb(), userId, ingredientId, productId));
}

export async function setPreferredAction(ingredientId: string, productId: string): Promise<ShopResult> {
  return shopChange('Choosing the preferred product', (userId) =>
    setPreferredProduct(getDb(), userId, ingredientId, productId),
  );
}

/** "Use pack label values": the product's label nutrition becomes the ingredient's. */
export async function useProductNutritionAction(ingredientId: string, productId: string): Promise<ShopResult> {
  return shopChange('Using pack label values', async (userId) => {
    try {
      await copyProductNutrition(getDb(), userId, ingredientId, productId);
    } catch (err) {
      // The product was read but its label gave no values: say that, not that it is gone.
      if (err instanceof NotFoundError && err.message === NO_LABEL_VALUES.message) {
        throw new ValidationError({ nutrition: NO_LABEL_MESSAGE });
      }
      throw err;
    }
  });
}

/** A price read off the shelf, in rand. */
export async function typePriceAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['productId', 'price']);
  try {
    await typePrice(getDb(), userId, values.productId, required(values.price), new Date());
  } catch (err) {
    return refused(previous, err, values, 'Typing a price');
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function setProductPackAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['productId', 'amount', 'unit']);
  try {
    await setProductPack(getDb(), userId, values.productId, {
      amount: required(values.amount),
      unit: values.unit as 'g' | 'ml' | 'each',
    });
  } catch (err) {
    return refused(previous, err, values, 'Setting a pack size');
  }
  revalidateScreens();
  return succeeded(previous);
}

/** Ties a cooked ingredient to its raw one with raw grams per 100 g cooked. */
export async function setRawLinkAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['cookedId', 'rawId', 'grams']);
  try {
    await setRawLink(getDb(), userId, values.cookedId, values.rawId, required(values.grams));
  } catch (err) {
    return refused(previous, err, values, 'Setting a raw weight');
  }
  revalidateScreens();
  return succeeded(previous);
}

/** The AI's guess at raw grams per 100 g cooked, to pre-fill the field; null when it has none. */
export async function suggestRawYieldAction(cookedId: string, rawId: string): Promise<{ grams: number | null }> {
  const { userId } = await requireOwner();
  try {
    return { grams: await suggestRawYield(getDb(), userId, getShopServices(), cookedId, rawId) };
  } catch (err) {
    if (!(err instanceof NotFoundError || err instanceof ValidationError)) logUnexpected('Suggesting a raw weight', err);
    return { grams: null };
  }
}

export async function setBoughtAsIsAction(ingredientId: string, value: boolean): Promise<ShopResult> {
  return shopChange('Marking bought as is', (userId) => setBoughtAsIs(getDb(), userId, ingredientId, value === true));
}

export async function setGramsPerItemAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['ingredientId', 'grams']);
  try {
    await setGramsPerItem(getDb(), userId, values.ingredientId, required(values.grams));
  } catch (err) {
    return refused(previous, err, values, 'Setting grams per item');
  }
  revalidateScreens();
  return succeeded(previous);
}
