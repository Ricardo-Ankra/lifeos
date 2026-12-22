import { describe, expect, it } from 'vitest';
import { isOwnSite, untrustedFigures, printsFigures, rankSources } from './menu-sources';

const page = (url: string, title = '', text = '') => ({ url, title, text });

describe('isOwnSite', () => {
  it('is the restaurant whose name is the first part of the address', () => {
    expect(isOwnSite('Burger King', page('https://www.burgerking.co.za/menu'))).toBe(true);
    expect(isOwnSite("Nando's", page('https://www.nandos.co.za/eat/menu'))).toBe(true);
    expect(isOwnSite('The Hussar Grill', page('https://hussargrill.co.za/'))).toBe(true);
  });

  it('allows an area typed after the name', () => {
    expect(isOwnSite('Steers Rosebank', page('https://www.steers.co.za/menu'))).toBe(true);
  });

  it('is not a site that only carries the name in a longer address or in its path', () => {
    expect(isOwnSite('Burger King', page('https://burger-king-menu.net/burger-king-nutrition'))).toBe(false);
    expect(isOwnSite('Burger King', page('https://glyco.co.za/eat-out/burgerking'))).toBe(false);
  });

  it('is false for an address that does not parse', () => {
    expect(isOwnSite('Burger King', page('javascript:alert(1)'))).toBe(false);
  });
});

describe('untrustedFigures', () => {
  it('is a page whose address or title is about prices', () => {
    expect(untrustedFigures(page('https://menupricesza.org/burger-king-menu/'))).toBe(true);
    expect(untrustedFigures(page('https://menuprices.co.za/menu/burger-king/'))).toBe(true);
    expect(untrustedFigures(page('https://example.com/bk', 'Burger King Menu With Updated Prices in South Africa'))).toBe(true);
  });

  // Anyone can upload there, so the market and the date are unknown: a KFC PDF came up for Burger King.
  it('is a document someone uploaded to a sharing site', () => {
    expect(untrustedFigures(page('https://www.scribd.com/document/766280108/Nutrition-CHKNG'))).toBe(true);
    expect(untrustedFigures(page('https://ro.scribd.com/document/211884988/TAKE-AWAY-MENU-Steers'))).toBe(true);
  });

  it('is not a nutrition page', () => {
    expect(untrustedFigures(page('https://glyco.co.za/eat-out/burgerking', 'Burger King calories and macros'))).toBe(false);
    expect(untrustedFigures(page('https://www.menucalories.co.za/steers', 'Steers menu calories'))).toBe(false);
  });
});

describe('printsFigures', () => {
  it('finds an energy figure in kcal, kJ or calories', () => {
    expect(printsFigures(page('u', '', 'Chicken Wings: 563 kcal, with 66.4 g protein'))).toBe(true);
    expect(printsFigures(page('u', '', 'the plain Hamburger at 229kj'))).toBe(true);
    expect(printsFigures(page('u', '', 'WHOPPER 2 372 kJ'))).toBe(true);
    expect(printsFigures(page('u', '', '650 calories'))).toBe(true);
  });

  it('finds none in a page of names and allergens', () => {
    expect(printsFigures(page('u', '', 'WHOPPER Medium Meal. This item contains milk, eggs, soy.'))).toBe(false);
  });
});

describe('rankSources', () => {
  // The results a live search for Burger King gave on 2026-12-22, cut down.
  const prices = page('https://menupricesza.org/burger-king-menu/', 'Burger King Menu With Updated Prices', 'WHOPPER Meal 950 kcal');
  const glyco = page('https://glyco.co.za/eat-out/burgerking', 'Burger King calories and macros', 'Chicken Wings: 563 kcal');
  const article = page('https://www.thesouthafrican.com/healthiest-burger-king', 'Healthiest Burger King', 'Hamburger at 229kj');
  const ownNoFigures = page('https://www.burgerking.co.za/menu/picker-1', 'WHOPPER Medium Meal', 'This item contains milk.');
  const ownFigures = page('https://www.burgerking.co.za/nutrition', 'Nutrition', 'WHOPPER 567 kcal');
  const otherPrices = page('https://menuprices.co.za/menu/burger-king/', 'Burger King Menu Prices', 'Vegan Royale Meal R89');
  const upload = page('https://www.scribd.com/document/1/Nutrition', 'Nutrition', 'Whopper 609.3 kcal');

  it('puts the own site and South African pages with figures first, and price lists and uploads last', () => {
    const ranked = rankSources('Burger King', [prices, upload, glyco, article, ownNoFigures, otherPrices, ownFigures]);
    expect(ranked.map((r) => r.url)).toEqual([
      ownFigures.url,
      glyco.url,
      ownNoFigures.url,
      article.url,
      prices.url,
      upload.url,
      otherPrices.url,
    ]);
  });

  // A live Nando's search put a .net calculator with the UK menu's figures above nandos.co.za.
  it('puts the own site above a page with figures from outside South Africa', () => {
    const foreign = page('https://nutritioncalculators.net/nandos-nutrition-calculator/', 'Nandos', 'Butterfly 1037 kcal');
    const own = page('https://www.nandos.co.za/eat/order/menu', 'Menu', 'Flame-grilled PERi-PERi chicken');
    const local = page('https://glyco.co.za/eat-out/nandos', 'Nandos calories', 'Quarter chicken 380 kcal');
    const other = page('https://www.example.com/nandos-review', 'Review', 'We ate at Nandos');
    expect(rankSources("Nando's", [other, foreign, own, local]).map((r) => r.url)).toEqual([
      local.url,
      own.url,
      foreign.url,
      other.url,
    ]);
  });

  it('keeps the search order within a rank and leaves the input alone', () => {
    const calories = page('https://menucalories.co.za/burger-king', 'Burger King calories', 'Whopper 567 kcal');
    const input = [calories, glyco];
    expect(rankSources('Burger King', input)).toEqual([calories, glyco]);
    expect(input).toEqual([calories, glyco]);
  });
});
