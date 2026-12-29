import { describe, expect, it } from 'vitest';
import { createUsdaClient, per100gFromUsda, UsdaUnavailableError } from './usda';
import { createFakeUsdaClient } from './usda-fake';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('per100gFromUsda', () => {
  it('reads Foundation energy from Atwater factors', () => {
    expect(
      per100gFromUsda([
        { nutrientId: 1003, value: 22.5 },
        { nutrientId: 1004, value: 1.93 },
        { nutrientId: 1005, value: 0 },
        { nutrientId: 2047, value: 106 },
        { nutrientId: 2048, value: 112 },
      ]),
    ).toEqual({ kcal: 112, proteinG: 22.5, carbsG: 0, fatG: 1.93, fibreG: null });
  });

  it('prefers 1008 and reads the single-food shape', () => {
    expect(
      per100gFromUsda([
        { nutrient: { id: 1008 }, amount: 172 },
        { nutrient: { id: 1003 }, amount: 20.8 },
      ]),
    ).toEqual({ kcal: 172, proteinG: 20.8, carbsG: 0, fatG: 0, fibreG: null });
  });

  it('falls back to 2047 when 2048 is absent', () => {
    expect(per100gFromUsda([{ nutrientId: 2047, value: 106 }])?.kcal).toBe(106);
  });

  it('computes energy from macros when no energy nutrient exists', () => {
    expect(
      per100gFromUsda([
        { nutrientId: 1003, value: 10 },
        { nutrientId: 1004, value: 5 },
        { nutrientId: 1005, value: 20 },
      ]),
    ).toEqual({ kcal: 165, proteinG: 10, carbsG: 20, fatG: 5, fibreG: null });
  });

  it('reads fibre in both shapes, and leaves it not known when USDA gives none', () => {
    const base = [
      { nutrientId: 1008, value: 127 },
      { nutrientId: 1003, value: 9 },
      { nutrientId: 1005, value: 16 },
      { nutrientId: 1004, value: 0.5 },
    ];
    expect(per100gFromUsda([...base, { nutrientId: 1079, value: 7.4 }])?.fibreG).toBe(7.4);
    expect(per100gFromUsda([...base, { nutrient: { id: 1079 }, amount: 0 }])?.fibreG).toBe(0);
    expect(per100gFromUsda(base)?.fibreG).toBeNull();
    expect(per100gFromUsda([...base, { nutrientId: 1079, value: 140 }])).toMatchObject({ kcal: 127, fibreG: null });
  });

  it('negative carbs read as 0', () => {
    expect(
      per100gFromUsda([
        { nutrientId: 1008, value: 100 },
        { nutrientId: 1005, value: -0.4 },
      ])?.carbsG,
    ).toBe(0);
  });

  it('no energy and missing macros gives null', () => {
    expect(per100gFromUsda([{ nutrientId: 1003, value: 10 }])).toBeNull();
    expect(per100gFromUsda([])).toBeNull();
  });
});

describe('createUsdaClient', () => {
  it('search sends the data types and key, and maps foods', async () => {
    let seen = '';
    const fetchStub = (async (input: RequestInfo | URL) => {
      seen = String(input);
      return jsonResponse({
        foods: [
          {
            fdcId: 2646170,
            description: 'Chicken, breast, boneless, skinless, raw',
            dataType: 'Foundation',
            foodNutrients: [
              { nutrientId: 1004, nutrientName: 'Total lipid (fat)', unitName: 'G', value: 1.93 },
              { nutrientId: 1003, nutrientName: 'Protein', unitName: 'G', value: 22.5 },
              { nutrientId: 1005, nutrientName: 'Carbohydrate', unitName: 'G', value: 0 },
              { nutrientId: 2047, nutrientName: 'Energy (Atwater General)', unitName: 'KCAL', value: 106 },
              { nutrientId: 2048, nutrientName: 'Energy (Atwater Specific)', unitName: 'KCAL', value: 112 },
            ],
          },
          { fdcId: 1, description: 'Empty', dataType: 'Foundation', foodNutrients: [] },
        ],
      });
    }) as typeof fetch;

    const client = createUsdaClient({ apiKey: 'KEY123', fetch: fetchStub });
    const result = await client.search('chicken breast');

    expect(seen).toContain('https://api.nal.usda.gov/fdc/v1/foods/search?');
    expect(seen).toContain('dataType=Foundation,SR%20Legacy');
    expect(seen).toContain('pageSize=5');
    expect(seen).toContain('api_key=KEY123');
    expect(seen).toContain('query=chicken%20breast');
    expect(result).toEqual([
      {
        fdcId: 2646170,
        description: 'Chicken, breast, boneless, skinless, raw',
        per100g: { kcal: 112, proteinG: 22.5, carbsG: 0, fatG: 1.93, fibreG: null },
      },
    ]);
  });

  it('search throws UsdaUnavailableError on 500', async () => {
    const client = createUsdaClient({
      apiKey: 'k',
      fetch: (async () => jsonResponse({}, 500)) as typeof fetch,
    });
    await expect(client.search('rice')).rejects.toBeInstanceOf(UsdaUnavailableError);
  });

  it('throws UsdaUnavailableError on a network error', async () => {
    const client = createUsdaClient({
      apiKey: 'k',
      fetch: (async () => {
        throw new TypeError('network down');
      }) as typeof fetch,
    });
    await expect(client.get(1)).rejects.toBeInstanceOf(UsdaUnavailableError);
  });

  it('get returns null on 404', async () => {
    const client = createUsdaClient({
      apiKey: 'k',
      fetch: (async () => jsonResponse({}, 404)) as typeof fetch,
    });
    await expect(client.get(999)).resolves.toBeNull();
  });

  it('get maps the single-food shape', async () => {
    let seen = '';
    const client = createUsdaClient({
      apiKey: 'k',
      fetch: (async (input: RequestInfo | URL) => {
        seen = String(input);
        return jsonResponse({
          fdcId: 171474,
          description: 'Chicken, broilers or fryers, breast',
          foodNutrients: [
            { nutrient: { id: 1003, number: '203', name: 'Protein', unitName: 'g' }, amount: 20.8 },
            { nutrient: { id: 1004, number: '204', name: 'Fat', unitName: 'g' }, amount: 9.25 },
            { nutrient: { id: 1005, number: '205', name: 'Carbs', unitName: 'g' }, amount: 0 },
            { nutrient: { id: 1008, number: '208', name: 'Energy', unitName: 'kcal' }, amount: 172 },
          ],
        });
      }) as typeof fetch,
    });
    const food = await client.get(171474);
    expect(seen).toBe('https://api.nal.usda.gov/fdc/v1/food/171474?api_key=k');
    expect(food).toEqual({
      fdcId: 171474,
      description: 'Chicken, broilers or fryers, breast',
      per100g: { kcal: 172, proteinG: 20.8, carbsG: 0, fatG: 9.25, fibreG: null },
    });
  });
});

describe('createFakeUsdaClient', () => {
  it('fake search matches every word', async () => {
    const client = createFakeUsdaClient();
    const chicken = await client.search('chicken breast');
    expect(chicken.map((c) => c.description)).toEqual([
      'Chicken, breast, boneless, skinless, raw',
    ]);
    const basmati = await client.search('basmati rice');
    expect(basmati.map((c) => c.description)).toEqual(['Rice, basmati, white, raw']);
  });

  it('fake get looks up by fdcId', async () => {
    const client = createFakeUsdaClient();
    const [first] = await client.search('olive');
    expect(first).toBeDefined();
    await expect(client.get(first!.fdcId)).resolves.toEqual(first);
    await expect(client.get(1)).resolves.toBeNull();
  });
});
