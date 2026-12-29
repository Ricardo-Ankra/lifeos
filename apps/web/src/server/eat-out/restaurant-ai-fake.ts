import { restaurantKey } from '@/domain/dish-figures';
import {
  RestaurantAiBusyError,
  RestaurantAiUnavailableError,
  type RawCheck,
  type RawDish,
  type RawFigures,
  type RestaurantAi,
  type SearchResult,
} from './restaurant-ai';

type FakeDish = { dish: RawDish; estimate: RawFigures };

const STEERS_SOURCE: SearchResult = {
  url: 'https://www.menucalories.co.za/steers',
  title: 'Steers menu calories',
  text: 'Steers menu with energy and protein per item, at branches such as Rosebank and Sea Point.',
};

const MOONLIGHT_SOURCE: SearchResult = {
  url: 'https://www.example.com/moonlight-grill',
  title: 'Moonlight Grill menu',
  text: 'Moonlight Grill. Grilled hake.',
};

function listed(
  name: string,
  comesWith: string | null,
  type: string,
  energy: [number, 'kcal' | 'kJ'] | null,
  macros: [number, number, number] | null,
  estimate: [number, number, number, number, number | null],
): FakeDish {
  return {
    dish: {
      name,
      comesWith,
      type,
      energy: energy?.[0] ?? null,
      energyUnit: energy?.[1] ?? null,
      proteinG: macros?.[0] ?? null,
      carbsG: macros?.[1] ?? null,
      fatG: macros?.[2] ?? null,
      fibreG: null,
      source: 0,
    },
    estimate: { kcal: estimate[0], proteinG: estimate[1], carbsG: estimate[2], fatG: estimate[3], fibreG: estimate[4] },
  };
}

/** Later steps and the end to end run rely on these exact values. */
const STEERS: FakeDish[] = [
  listed('Flame-grilled chicken', 'side salad', 'main', [520, 'kcal'], [48, 20, 27], [560, 45, 22, 30, 3]),
  listed('Burger & Chips', null, 'main', [299, 'kcal'], null, [900, 35, 95, 42, 7]),
  listed('Grilled chicken salad', null, 'light', [1500, 'kJ'], [35, 12, 18], [380, 34, 14, 20, 4]),
  listed('King burger', 'chips', 'main', null, null, [1150, 48, 100, 60, 6]),
  listed('Ribs 400 g', null, 'main', null, null, [1200, 70, 60, 75, 2]),
  listed('Chips', null, 'side', [380, 'kcal'], null, [400, 5, 50, 20, 5]),
  listed('Milkshake', null, 'drink', null, null, [550, 12, 80, 20, null]),
];

const MOONLIGHT: FakeDish[] = [listed('Grilled hake', null, 'main', null, null, [600, 45, 40, 28, 4])];

const ESTIMATES = new Map([...STEERS, ...MOONLIGHT].map((d) => [restaurantKey(d.dish.name ?? ''), d.estimate]));

const CHECKED: RawFigures = { kcal: 800, proteinG: 40, carbsG: 70, fatG: 40, fibreG: 5 };
const SKIP_THE_CHIPS = { change: 'skip the chips', kcal: 380, proteinG: 4, carbsG: 48, fatG: 19, fibreG: 4 };

function isSteers(key: string): boolean {
  return key.includes('steers') || key.includes('stears');
}

/** Throws as the busy and down restaurants do. */
function failFor(key: string): void {
  if (key.includes('busy')) throw new RestaurantAiBusyError();
  if (key.includes('down')) throw new RestaurantAiUnavailableError();
}

/**
 * Fixed stand-in for the Gateway restaurant AI, used in development, tests and the end to end run.
 * Restaurants are chosen by what `restaurantKey` of the typed text contains.
 */
export function createFakeRestaurantAi(): RestaurantAi & { calls: string[] } {
  const calls: string[] = [];

  function start(call: keyof RestaurantAi, signal: AbortSignal): void {
    calls.push(call);
    if (signal.aborted) throw new RestaurantAiUnavailableError(undefined, { cause: signal.reason });
  }

  return {
    calls,

    async search(restaurant, signal) {
      start('search', signal);
      const key = restaurantKey(restaurant);
      failFor(key);
      if (key.includes('nomenu')) return [];
      return [isSteers(key) ? STEERS_SOURCE : MOONLIGHT_SOURCE];
    },

    async readMenu(restaurant, results, signal) {
      start('readMenu', signal);
      if (results.length === 0) return { restaurant: null, dishes: [] };
      return isSteers(restaurantKey(restaurant))
        ? { restaurant: 'Steers', dishes: STEERS.map((d) => ({ ...d.dish })) }
        : { restaurant: 'Moonlight Grill', dishes: MOONLIGHT.map((d) => ({ ...d.dish })) };
    },

    async estimate(_restaurant, dishes, signal) {
      start('estimate', signal);
      return dishes.flatMap((d) => {
        const figures = ESTIMATES.get(restaurantKey(d.name));
        return figures ? [{ key: d.key, ...figures }] : [];
      });
    },

    async check(input, signal) {
      start('check', signal);
      failFor(restaurantKey(input.restaurant));
      return input.typed.flatMap((t): RawCheck[] => {
        const typedKey = restaurantKey(t.text);
        if (typedKey.includes('mystery')) return [];
        const saved = input.saved.find((s) => {
          const savedKey = restaurantKey(s.name);
          return typedKey !== '' && savedKey !== '' && (typedKey.startsWith(savedKey) || savedKey.startsWith(typedKey));
        });
        return [
          {
            key: t.key,
            savedRef: saved?.ref ?? null,
            name: saved?.name ?? t.text.trim(),
            comesWith: saved?.comesWith ?? null,
            type: 'main',
            ...CHECKED,
            lighter: typedKey.includes('chips') ? { ...SKIP_THE_CHIPS } : null,
          },
        ];
      });
    },
  };
}
