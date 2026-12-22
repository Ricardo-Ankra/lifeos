/**
 * Roman's Pizza's own nutritional analysis, "Pizza & Salad Nutritional Analysis 2022" (dated
 * 6 September 2022), as Roman's published it on cdn.romanspizza.co.za. Roman's no longer serves
 * it, and its ordering site and menu carry no figures, so this copy of the guide is the only
 * official source. Each row is one whole pizza: size, base, energy in kJ, then protein,
 * glycaemic carbohydrate and fat in grams, exactly as printed.
 *
 * Only pizzas still sold are kept; in December 2026 no store sold the Greek (Olives),
 * Vegetarian, Bolognaise, Supreme or Quattro. The salads and dressings are given per 100 g
 * with no serving, so they are left out.
 */

export type RomansSize = "Small" | "Medium" | "Large";
export type RomansBase = "Traditional" | "Pan";
export type RomansRow = readonly [
  size: RomansSize,
  base: RomansBase,
  kJ: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
];

export const ROMANS_GUIDE: readonly (readonly [
  pizza: string,
  rows: readonly RomansRow[],
])[] = [
  [
    "Classic Cheese",
    [
      ["Small", "Traditional", 2045.2, 28, 50.4, 19.4],
      ["Medium", "Traditional", 3239.1, 42.2, 88.9, 27.5],
      ["Large", "Traditional", 5724.9, 74.3, 157.5, 48.6],
      ["Small", "Pan", 2694.9, 34.1, 78.7, 21.2],
      ["Medium", "Pan", 3999.9, 49.5, 122, 29.6],
      ["Large", "Pan", 7053.9, 87.1, 215.2, 52.3],
    ],
  ],
  [
    "Margherita",
    [
      ["Small", "Traditional", 2326.8, 28.1, 50.4, 27],
      ["Medium", "Traditional", 3661.5, 42.4, 88.9, 38.9],
      ["Large", "Traditional", 6569.7, 74.7, 157.5, 71.3],
      ["Small", "Pan", 2976.5, 34.2, 78.7, 28.8],
      ["Medium", "Pan", 4422.3, 49.7, 122, 41],
      ["Large", "Pan", 7898.7, 87.4, 215.2, 75],
    ],
  ],
  [
    "Hawaiian",
    [
      ["Small", "Traditional", 2627.5, 34.7, 57.8, 28.8],
      ["Medium", "Traditional", 4111.6, 52.9, 99.3, 41.6],
      ["Large", "Traditional", 6908, 88.9, 171, 68],
      ["Small", "Pan", 3277.2, 40.9, 86.2, 30.6],
      ["Medium", "Pan", 4872.4, 60.2, 132.4, 43.7],
      ["Large", "Pan", 8237, 101.7, 228.8, 71.7],
    ],
  ],
  [
    "Regina",
    [
      ["Small", "Traditional", 2567, 36.4, 51.7, 29.1],
      ["Medium", "Traditional", 4035.2, 55.6, 90.8, 42],
      ["Large", "Traditional", 6840.6, 93.8, 160.1, 68.7],
      ["Small", "Pan", 3216.7, 42.5, 80.1, 30.8],
      ["Medium", "Pan", 4796, 62.9, 123.9, 44.1],
      ["Large", "Pan", 8169.6, 106.6, 217.8, 72.3],
    ],
  ],
  [
    "Pepperoni Deluxe",
    [
      ["Small", "Traditional", 2293.9, 32.9, 50.3, 23.9],
      ["Medium", "Traditional", 3768, 52.5, 89, 37],
      ["Large", "Traditional", 6725, 93.9, 157.6, 66.6],
      ["Small", "Pan", 2943.7, 39, 78.7, 25.7],
      ["Medium", "Pan", 4528.8, 59.8, 122, 39.1],
      ["Large", "Pan", 8053.9, 106.7, 215.3, 70.3],
    ],
  ],
  [
    "Tropical",
    [
      ["Small", "Traditional", 2411.2, 36.7, 56.9, 22.5],
      ["Medium", "Traditional", 3852.7, 56.3, 98.2, 33.6],
      ["Large", "Traditional", 6496.7, 92.1, 169.4, 56.1],
      ["Small", "Pan", 3060.9, 42.8, 85.3, 24.2],
      ["Medium", "Pan", 4613.5, 63.6, 131.2, 35.7],
      ["Large", "Pan", 7825.7, 104.9, 227.1, 59.8],
    ],
  ],
  [
    "Greek (Spinach)",
    [
      ["Small", "Traditional", 2582.7, 33.2, 50.2, 31.6],
      ["Medium", "Traditional", 4244, 52.3, 88.8, 50.1],
      ["Large", "Traditional", 7251.9, 91.5, 157.3, 82.1],
      ["Small", "Pan", 3232.4, 39.3, 78.6, 33.4],
      ["Medium", "Pan", 5004.8, 59.7, 121.8, 52.2],
      ["Large", "Pan", 8580.9, 104.3, 215, 85.7],
    ],
  ],
  [
    "Tangy Russian",
    [
      ["Small", "Traditional", 2943, 37.7, 72, 29.7],
      ["Medium", "Traditional", 4662.1, 58.3, 121.3, 44.3],
      ["Large", "Traditional", 8386.2, 106.9, 213.9, 80.7],
      ["Small", "Pan", 3592.8, 43.8, 100.3, 31.5],
      ["Medium", "Pan", 5422.9, 65.7, 154.4, 46.4],
      ["Large", "Pan", 9715.2, 119.7, 271.7, 84.4],
    ],
  ],
  [
    "Bacon Supreme",
    [
      ["Small", "Traditional", 2361.9, 38.6, 51.2, 22.7],
      ["Medium", "Traditional", 3798.7, 59.6, 90.4, 34],
      ["Large", "Traditional", 6518.4, 99.3, 160, 57.4],
      ["Small", "Pan", 3011.6, 44.7, 79.6, 24.5],
      ["Medium", "Pan", 4559.5, 66.9, 123.5, 36.1],
      ["Large", "Pan", 7847.4, 112.1, 217.8, 61.1],
    ],
  ],
  [
    "Hot One",
    [
      ["Small", "Traditional", 2368.8, 31.5, 66.2, 19.2],
      ["Medium", "Traditional", 3790.4, 48.6, 111.8, 28.9],
      ["Large", "Traditional", 6548.1, 83.6, 192.4, 50.4],
      ["Small", "Pan", 3018.5, 37.6, 94.5, 21],
      ["Medium", "Pan", 4551.2, 55.9, 144.9, 31],
      ["Large", "Pan", 7877.1, 96.4, 250.2, 54.1],
    ],
  ],
  [
    "Fetaroni",
    [
      ["Small", "Traditional", 2875.5, 39.8, 50.2, 36.5],
      ["Medium", "Traditional", 4688, 62.9, 88.8, 57.2],
      ["Large", "Traditional", 8316.5, 111, 157.3, 101.9],
      ["Small", "Pan", 3525.2, 45.9, 78.6, 38.3],
      ["Medium", "Pan", 5448.8, 70.2, 121.9, 59.3],
      ["Large", "Pan", 9645.4, 123.8, 215, 105.6],
    ],
  ],
  [
    "Four in One",
    [
      ["Small", "Traditional", 2929.7, 45.4, 54.9, 33.3],
      ["Medium", "Traditional", 4623.9, 69.8, 95.1, 49.5],
      ["Large", "Traditional", 7985, 117.4, 168.8, 84.8],
      ["Small", "Pan", 3579.4, 51.5, 83.3, 35],
      ["Medium", "Pan", 5384.6, 77.1, 128.2, 51.6],
      ["Large", "Pan", 9313.9, 130.2, 226.5, 88.4],
    ],
  ],
  [
    "Seafood",
    [
      ["Small", "Traditional", 2540.5, 44.1, 50.9, 25.9],
      ["Medium", "Traditional", 4083.8, 67.7, 89.8, 39.4],
      ["Large", "Traditional", 7184.9, 111.8, 158.6, 72.1],
      ["Small", "Pan", 3190.2, 50.2, 79.2, 27.7],
      ["Medium", "Pan", 4844.6, 75, 122.8, 41.5],
      ["Large", "Pan", 8513.9, 124.6, 216.3, 75.7],
    ],
  ],
  [
    "BBQ Chicken & Mushroom",
    [
      ["Small", "Traditional", 2365.1, 39.4, 50.3, 22.8],
      ["Medium", "Traditional", 3756.8, 59.4, 88.7, 33.7],
      ["Large", "Traditional", 6705, 105.9, 157.8, 60.4],
      ["Small", "Pan", 3014.9, 45.6, 78.7, 24.6],
      ["Medium", "Pan", 4517.6, 66.7, 121.7, 35.8],
      ["Large", "Pan", 8034, 118.7, 215.6, 64.1],
    ],
  ],
  [
    "BBQ Chicken & Pineapple",
    [
      ["Small", "Traditional", 2425.6, 37.8, 56.4, 22.6],
      ["Medium", "Traditional", 3833.2, 56.7, 97.2, 33.3],
      ["Large", "Traditional", 6772.4, 101, 168.8, 59.7],
      ["Small", "Pan", 3075.4, 43.9, 84.8, 24.4],
      ["Medium", "Pan", 4594, 64, 130.3, 35.4],
      ["Large", "Pan", 8101.4, 113.8, 226.5, 63.4],
    ],
  ],
  [
    "BBQ Chicken Supreme",
    [
      ["Small", "Traditional", 2334.8, 37.8, 50.7, 22.6],
      ["Medium", "Traditional", 3712.8, 56.9, 89.5, 33.3],
      ["Large", "Traditional", 6633.6, 101.7, 159.4, 59.7],
      ["Small", "Pan", 2984.6, 43.9, 79.1, 24.4],
      ["Medium", "Pan", 4473.6, 64.2, 122.5, 35.4],
      ["Large", "Pan", 7962.6, 114.5, 217.2, 63.4],
    ],
  ],
  [
    "Peri-Peri Chicken",
    [
      ["Small", "Traditional", 2346.3, 37.3, 52.2, 22.5],
      ["Medium", "Traditional", 3733.3, 56.3, 91.6, 33.2],
      ["Large", "Traditional", 6667, 100.2, 163.4, 59.6],
      ["Small", "Pan", 2996.1, 43.4, 80.6, 24.3],
      ["Medium", "Pan", 4494.1, 63.6, 124.7, 35.3],
      ["Large", "Pan", 7996, 113, 221.1, 63.2],
    ],
  ],
  [
    "Chicken n\u2019 Mayo (Bacon)",
    [
      ["Small", "Traditional", 2914.2, 46.4, 49.7, 34.7],
      ["Medium", "Traditional", 4743.5, 70.1, 88.3, 55.7],
      ["Large", "Traditional", 8288.3, 121.5, 157.8, 96.1],
      ["Small", "Pan", 3563.9, 52.6, 78, 36.5],
      ["Medium", "Pan", 5504.3, 77.4, 121.3, 57.8],
      ["Large", "Pan", 9617.3, 134.2, 215.5, 99.8],
    ],
  ],
  [
    "Chicken n\u2019 Mayo (Feta)",
    [
      ["Small", "Traditional", 3057.4, 44.3, 49.2, 39.8],
      ["Medium", "Traditional", 4958.3, 66.8, 87.5, 63.3],
      ["Large", "Traditional", 8486.2, 114.8, 156.7, 105],
      ["Small", "Pan", 3707.1, 50.4, 77.6, 41.6],
      ["Medium", "Pan", 5719.1, 74.1, 120.6, 65.4],
      ["Large", "Pan", 9815.2, 127.6, 214.4, 108.7],
    ],
  ],
  [
    "BBQ Spare Rib & Mushroom",
    [
      ["Small", "Traditional", 2473.7, 45.3, 55.1, 21],
      ["Medium", "Traditional", 3926.2, 66.8, 98.1, 30.8],
      ["Large", "Traditional", 6971.9, 119.8, 169.8, 56.1],
      ["Small", "Pan", 3123.4, 51.5, 83.5, 22.7],
      ["Medium", "Pan", 4687, 74.1, 131.1, 32.9],
      ["Large", "Pan", 8300.9, 132.5, 227.5, 59.8],
    ],
  ],
  [
    "BBQ Spare Rib & Pineapple",
    [
      ["Small", "Traditional", 2534.2, 43.7, 61.2, 20.7],
      ["Medium", "Traditional", 4032.4, 64.7, 106.6, 30.9],
      ["Large", "Traditional", 7039.3, 114.9, 180.8, 55.4],
      ["Small", "Pan", 3183.9, 49.8, 89.6, 22.5],
      ["Medium", "Pan", 4793.2, 72, 139.7, 33],
      ["Large", "Pan", 8368.3, 127.7, 238.5, 59.1],
    ],
  ],
  [
    "Sweet Chilli Chicken",
    [
      ["Small", "Traditional", 3032.9, 44.8, 63.6, 32.7],
      ["Medium", "Traditional", 4717.8, 67.3, 106.3, 48.4],
      ["Large", "Traditional", 7988, 115.2, 183.3, 79.9],
      ["Small", "Pan", 3682.6, 51, 91.9, 34.4],
      ["Medium", "Pan", 5478.6, 74.6, 139.4, 50.5],
      ["Large", "Pan", 9317, 128, 241, 83.6],
    ],
  ],
];
