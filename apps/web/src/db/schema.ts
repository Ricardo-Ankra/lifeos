import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { DAY_RATINGS } from '../domain/day-rating';
import { EXERCISE_KINDS } from '../domain/strength';
import { DIVISIONS, TIMED_EVENTS, TIMED_KINDS } from '../domain/timed';
import { GOAL_KINDS, PACE_KINDS } from '../domain/goal';
import { PLAN_LINKS, PLANNED_KINDS } from '../domain/planned-workouts';
import * as authSchema from './auth-schema';
import { user } from './auth-schema';

export * from './auth-schema';

export const sexEnum = pgEnum('sex', ['male', 'female']);
export const energyUnitEnum = pgEnum('energy_unit', ['kcal', 'kj']);
export const foodSourceEnum = pgEnum('food_source', ['manual', 'planned', 'text', 'cheat', 'recipe']);
export const ingredientStateEnum = pgEnum('ingredient_state', ['raw', 'cooked', 'na']);
export const ingredientKindEnum = pgEnum('ingredient_kind', ['generic', 'packaged']);
export const nutritionSourceEnum = pgEnum('nutrition_source', ['usda', 'estimate', 'label', 'product']);
export const shopEnum = pgEnum('shop', ['woolworths']);
export const priceSourceEnum = pgEnum('price_source', ['shop', 'typed']);
export const packUnitEnum = pgEnum('pack_unit', ['g', 'ml', 'each']);
export const priceRunKindEnum = pgEnum('price_run_kind', ['daily', 'manual']);
export const priceRunOutcomeEnum = pgEnum('price_run_outcome', ['running', 'ok', 'blocked', 'error']);

export const dishTypeEnum = pgEnum('dish_type', ['main', 'light', 'side', 'dessert', 'drink']);
export const dishBasisEnum = pgEnum('dish_basis', ['menu', 'estimate', 'owner']);

export const dayRatingEnum = pgEnum('day_rating_kind', DAY_RATINGS);

export const exerciseKindEnum = pgEnum('exercise_kind', EXERCISE_KINDS);
export const goalKindEnum = pgEnum('goal_kind', GOAL_KINDS);
export const goalPaceKindEnum = pgEnum('goal_pace_kind', PACE_KINDS);
export const plannedWorkoutKindEnum = pgEnum('planned_workout_kind', PLANNED_KINDS);
export const workoutPlanLinkEnum = pgEnum('workout_plan_link', PLAN_LINKS);

export const timedKindEnum = pgEnum('timed_kind', TIMED_KINDS);
export const timedEventEnum = pgEnum('timed_event', TIMED_EVENTS);
export const divisionEnum = pgEnum('hyrox_division', DIVISIONS);

export const mealSlotEnum = pgEnum('meal_slot', ['breakfast', 'lunch', 'dinner', 'snack']);

export type MealSlot = (typeof mealSlotEnum.enumValues)[number];
export type IngredientState = (typeof ingredientStateEnum.enumValues)[number];
export type DishType = (typeof dishTypeEnum.enumValues)[number];
export type DishBasis = (typeof dishBasisEnum.enumValues)[number];
export type IngredientKind = (typeof ingredientKindEnum.enumValues)[number];
export type NutritionSource = (typeof nutritionSourceEnum.enumValues)[number];
export type Shop = (typeof shopEnum.enumValues)[number];

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' });

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const profile = pgTable('profile', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  sex: sexEnum('sex'),
  birthDate: date('birth_date', { mode: 'string' }),
  heightCm: doublePrecision('height_cm'),
  startWeightKg: doublePrecision('start_weight_kg'),
  // No longer read: goals live in the goal table since migration 0010.
  goalKgPerWeek: doublePrecision('goal_kg_per_week').notNull().default(1.0),
  ownerFloorKcal: integer('owner_floor_kcal'),
  // Null macro targets mean "use the default".
  proteinG: integer('protein_g'),
  fatG: integer('fat_g'),
  carbsG: integer('carbs_g'),
  fibreG: integer('fibre_g'),
  energyUnit: energyUnitEnum('energy_unit').notNull().default('kcal'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const weighIn = pgTable(
  'weigh_in',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    day: date('day', { mode: 'string' }).notNull(),
    weightKg: doublePrecision('weight_kg').notNull(),
    // From an InBody scan, when there was one.
    bodyFatPct: doublePrecision('body_fat_pct'),
    muscleKg: doublePrecision('muscle_kg'),
    createdAt: createdAt(),
  },
  (t) => [unique('weigh_in_user_day_unique').on(t.userId, t.day)],
);

/** One row per change of goal. A week uses the latest version started by its Sunday. */
export const goal = pgTable(
  'goal',
  {
    userId: userId(),
    kind: goalKindEnum('kind').notNull(),
    startDay: date('start_day', { mode: 'string' }).notNull(),
    originDay: date('origin_day', { mode: 'string' }),
    originWeightKg: doublePrecision('origin_weight_kg'),
    targetWeightKg: doublePrecision('target_weight_kg'),
    targetDay: date('target_day', { mode: 'string' }),
    paceKind: goalPaceKindEnum('pace_kind').notNull(),
    // Percent of body weight a week, or kg a week.
    paceValue: doublePrecision('pace_value').notNull(),
    // kcal a day added to the estimated burn, or taken off when below zero.
    burnAdjustKcal: integer('burn_adjust_kcal').notNull().default(0),
    // The first day a check-in may suggest something again.
    hiddenUntil: date('suggestions_hidden_until', { mode: 'string' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.startDay] })],
);

export const planWeek = pgTable(
  'plan_week',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    carryInKcal: integer('carry_in_kcal').notNull().default(0),
    carryNote: text('carry_note'),
    // The owner undid the carry: it stays stored so it can be put back, but counts for nothing.
    carryOff: boolean('carry_off').notNull().default(false),
  },
  (t) => [unique('plan_week_user_week_unique').on(t.userId, t.weekStart)],
);

/** How the owner says a day gone by really went. No row means the day follows its log. */
export const dayRating = pgTable(
  'day_rating',
  {
    userId: userId(),
    day: date('day', { mode: 'string' }).notNull(),
    rating: dayRatingEnum('rating').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

export const ingredient = pgTable(
  'ingredient',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    name: text('name').notNull(),
    normName: text('norm_name').notNull(),
    state: ingredientStateEnum('state').notNull(),
    kind: ingredientKindEnum('kind').notNull(),
    // Nutrition per 100 g.
    kcal: doublePrecision('kcal').notNull(),
    proteinG: doublePrecision('protein_g').notNull(),
    carbsG: doublePrecision('carbs_g').notNull(),
    fatG: doublePrecision('fat_g').notNull(),
    // Null: not known. Never read as 0.
    fibreG: doublePrecision('fibre_g'),
    // When every place that could give the fibre had been asked, or the owner cleared it. Set: do not look again.
    fibreCheckedAt: timestamp('fibre_checked_at', { withTimezone: true }),
    source: nutritionSourceEnum('source').notNull(),
    usdaFdcId: integer('usda_fdc_id'),
    // Plan 4: where a product's label supplied the nutrition, and how a cooked item relates to its raw form.
    nutritionProductId: uuid('nutrition_product_id').references((): AnyPgColumn => product.id, { onDelete: 'set null' }),
    rawIngredientId: uuid('raw_ingredient_id').references((): AnyPgColumn => ingredient.id, { onDelete: 'set null' }),
    rawGramsPer100Cooked: doublePrecision('raw_grams_per_100_cooked'),
    gramsPerItem: doublePrecision('grams_per_item'),
    // The label's serving. Not a bought item: gramsPerItem stays the Shop's weight per item.
    servingG: doublePrecision('serving_g'),
    servingName: text('serving_name'),
    boughtAsIs: boolean('bought_as_is').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('ingredient_user_name_state_unique').on(t.userId, t.normName, t.state)],
);

/** Shared shop catalogue: no owner, one row per shop product. */
export const product = pgTable(
  'product',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shop: shopEnum('shop').notNull(),
    shopProductId: text('shop_product_id').notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    packAmount: doublePrecision('pack_amount'),
    packUnit: packUnitEnum('pack_unit'),
    soldByWeight: boolean('sold_by_weight').notNull().default(false),
    priceCents: integer('price_cents'),
    perKgCents: integer('per_kg_cents'),
    wasPriceCents: integer('was_price_cents'),
    onSpecial: boolean('on_special').notNull().default(false),
    priceSource: priceSourceEnum('price_source'),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    notSeenSince: timestamp('not_seen_since', { withTimezone: true }),
    categoryPath: text('category_path'),
    pagePath: text('page_path').notNull(),
    imageUrl: text('image_url'),
    // Nutrition per 100 g.
    kcal: doublePrecision('kcal'),
    proteinG: doublePrecision('protein_g'),
    carbsG: doublePrecision('carbs_g'),
    fatG: doublePrecision('fat_g'),
    fibreG: doublePrecision('fibre_g'),
    nutritionCheckedAt: timestamp('nutrition_checked_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('product_shop_product_unique').on(t.shop, t.shopProductId)],
);

export const priceHistory = pgTable(
  'price_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => product.id, { onDelete: 'cascade' }),
    priceCents: integer('price_cents').notNull(),
    wasPriceCents: integer('was_price_cents'),
    onSpecial: boolean('on_special').notNull().default(false),
    source: priceSourceEnum('source').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('price_history_product_checked_idx').on(t.productId, t.checkedAt)],
);

export const ingredientProduct = pgTable(
  'ingredient_product',
  {
    userId: userId(),
    ingredientId: uuid('ingredient_id')
      .notNull()
      .references(() => ingredient.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => product.id, { onDelete: 'cascade' }),
    preferred: boolean('preferred').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.ingredientId, t.productId] })],
);

export const shopMark = pgTable(
  'shop_mark',
  {
    userId: userId(),
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    ingredientId: uuid('ingredient_id')
      .notNull()
      .references(() => ingredient.id, { onDelete: 'cascade' }),
    ticked: boolean('ticked').notNull().default(false),
    alreadyHave: boolean('already_have').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.weekStart, t.ingredientId] })],
);

export const priceRun = pgTable('price_run', {
  id: uuid('id').primaryKey().defaultRandom(),
  shop: shopEnum('shop').notNull(),
  kind: priceRunKindEnum('kind').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  priced: integer('priced').notNull().default(0),
  notFound: integer('not_found').notNull().default(0),
  outcome: priceRunOutcomeEnum('outcome').notNull().default('running'),
  message: text('message'),
});

export const shopCategory = pgTable(
  'shop_category',
  {
    shop: shopEnum('shop').notNull(),
    path: text('path').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    // The parsed products of the category page.
    results: jsonb('results'),
  },
  (t) => [primaryKey({ columns: [t.shop, t.path] })],
);

export const recipe = pgTable(
  'recipe',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    name: text('name').notNull(),
    portions: integer('portions').notNull(),
    ingredientText: text('ingredient_text').notNull(),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('recipe_user_idx').on(t.userId)],
);

export const recipeLine = pgTable(
  'recipe_line',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipe.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    sourceText: text('source_text').notNull(),
    name: text('name').notNull(),
    state: ingredientStateEnum('state').notNull(),
    quantity: doublePrecision('quantity'),
    unit: text('unit'),
    grams: doublePrecision('grams'),
    ingredientId: uuid('ingredient_id').references(() => ingredient.id, { onDelete: 'set null' }),
  },
  (t) => [index('recipe_line_recipe_idx').on(t.recipeId)],
);

export const eater = pgTable(
  'eater',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    name: text('name').notNull(),
    portionFactor: doublePrecision('portion_factor').notNull(),
    isOwner: boolean('is_owner').notNull().default(false),
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('eater_user_name_unique').on(t.userId, sql`lower(${t.name})`),
    uniqueIndex('eater_one_owner').on(t.userId).where(sql`${t.isOwner}`),
  ],
);

export const planItem = pgTable(
  'plan_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    day: date('day', { mode: 'string' }).notNull(),
    slot: mealSlotEnum('slot').notNull(),
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipe.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    skipped: boolean('skipped').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('plan_item_user_day_idx').on(t.userId, t.day)],
);

export const planItemEater = pgTable(
  'plan_item_eater',
  {
    planItemId: uuid('plan_item_id')
      .notNull()
      .references(() => planItem.id, { onDelete: 'cascade' }),
    eaterId: uuid('eater_id')
      .notNull()
      .references(() => eater.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.planItemId, t.eaterId] })],
);

export const foodLog = pgTable(
  'food_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    day: date('day', { mode: 'string' }).notNull(),
    loggedAt: timestamp('logged_at', { withTimezone: true }).notNull(),
    source: foodSourceEnum('source').notNull(),
    name: text('name').notNull(),
    kcal: doublePrecision('kcal').notNull(),
    proteinG: doublePrecision('protein_g'),
    carbsG: doublePrecision('carbs_g'),
    fatG: doublePrecision('fat_g'),
    // The fibre known. Null: the whole entry is not known, and the next column means nothing.
    fibreG: doublePrecision('fibre_g'),
    // The calories of the foods in it whose fibre is not known.
    fibreUnknownKcal: doublePrecision('fibre_unknown_kcal').notNull().default(0),
    // Exactly what the owner typed, so a kJ entry still shows as typed after an edit.
    enteredUnit: energyUnitEnum('entered_unit').notNull(),
    enteredValue: doublePrecision('entered_value').notNull(),
    isEstimate: boolean('is_estimate').notNull().default(false),
    sourceNote: text('source_note'),
    recipeId: uuid('recipe_id').references(() => recipe.id, { onDelete: 'set null' }),
    planItemId: uuid('plan_item_id').references(() => planItem.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('food_log_user_day_idx').on(t.userId, t.day), unique('food_log_plan_item_unique').on(t.planItemId)],
);

/**
 * The foods a worked-out entry was made from, so their amounts can be changed after logging.
 * Each keeps its own figures per 100 g, so later changes to the saved food never move a logged entry.
 */
export const foodLogLine = pgTable(
  'food_log_line',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    foodLogId: uuid('food_log_id')
      .notNull()
      .references(() => foodLog.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    grams: doublePrecision('grams').notNull(),
    kcalPer100g: doublePrecision('kcal_per_100g').notNull(),
    proteinPer100g: doublePrecision('protein_per_100g').notNull(),
    carbsPer100g: doublePrecision('carbs_per_100g').notNull(),
    fatPer100g: doublePrecision('fat_per_100g').notNull(),
    fibrePer100g: doublePrecision('fibre_per_100g'),
    source: nutritionSourceEnum('source').notNull(),
    /** No amount was typed, so `grams` was a typical serving. Cleared once the owner sets it. */
    amountGuessed: boolean('amount_guessed').notNull().default(false),
  },
  (t) => [index('food_log_line_entry_idx').on(t.foodLogId)],
);

export const plannedWorkout = pgTable(
  'planned_workout',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    day: date('day', { mode: 'string' }).notNull(),
    kind: plannedWorkoutKindEnum('kind').notNull(),
    name: text('name').notNull(),
    minutes: integer('minutes').notNull(),
    /** A key from domain/activities, or null for something else. */
    activity: text('activity'),
    /** The typed burn. Null means estimate it from the activity. */
    kcal: doublePrecision('kcal'),
    position: integer('position').notNull(),
    skipped: boolean('skipped').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('planned_workout_user_day_idx').on(t.userId, t.day)],
);

/** How many workouts a week the owner aims for, from that week on. Null means the number was removed. */
export const weeklyNumber = pgTable(
  'weekly_number',
  {
    userId: userId(),
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    perWeek: integer('per_week'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.weekStart] })],
);

export const manualWorkout = pgTable(
  'manual_workout',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    day: date('day', { mode: 'string' }).notNull(),
    name: text('name').notNull(),
    kcal: doublePrecision('kcal').notNull(),
    minutes: integer('minutes').notNull(),
    /** True when `kcal` was worked out from `activity`, not typed. */
    isEstimate: boolean('is_estimate').notNull().default(false),
    /** A key from domain/activities, or null when none was chosen. */
    activity: text('activity'),
    /** The planned workout this one ticked off. One workout a plan. */
    plannedWorkoutId: uuid('planned_workout_id')
      .unique()
      .references(() => plannedWorkout.id, { onDelete: 'set null' }),
    /** How it ticked that plan off. It means nothing without a planned workout. */
    planLink: workoutPlanLinkEnum('plan_link'),
    createdAt: createdAt(),
  },
  (t) => [index('manual_workout_user_day_idx').on(t.userId, t.day)],
);

export const exercise = pgTable(
  'exercise',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    name: text('name').notNull(),
    normName: text('norm_name').notNull(),
    kind: exerciseKindEnum('kind').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('exercise_user_name_unique').on(t.userId, t.normName)],
);

/** The sets behind one workout. Its name, day, minutes, activity and energy live only on the workout. */
export const gymSession = pgTable('gym_session', {
  // Made by the phone, so a session sent twice is saved once.
  id: uuid('id').primaryKey(),
  userId: userId(),
  workoutId: uuid('workout_id')
    .notNull()
    .unique()
    .references(() => manualWorkout.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const gymSet = pgTable(
  'gym_set',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => gymSession.id, { onDelete: 'cascade' }),
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercise.id, { onDelete: 'cascade' }),
    exercisePosition: integer('exercise_position').notNull(),
    position: integer('position').notNull(),
    // For a bodyweight exercise, the added weight, which may be none.
    weightKg: doublePrecision('weight_kg'),
    reps: integer('reps').notNull(),
  },
  (t) => [index('gym_set_session_idx').on(t.sessionId), index('gym_set_exercise_idx').on(t.exerciseId)],
);

/** A best from before the owner used LifeOS. It is not a session or a workout. */
export const earlierBest = pgTable(
  'earlier_best',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercise.id, { onDelete: 'cascade' }),
    weightKg: doublePrecision('weight_kg'),
    reps: integer('reps').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('earlier_best_exercise_idx').on(t.exerciseId)],
);

/** A run, a Hyrox session or a sim. As for a gym session, its name, day, minutes and energy live only on the workout. */
export const timedSession = pgTable('timed_session', {
  workoutId: uuid('workout_id')
    .primaryKey()
    .references(() => manualWorkout.id, { onDelete: 'cascade' }),
  userId: userId(),
  kind: timedKindEnum('kind').notNull(),
});

/** One time. It is part of a workout, or stands alone with a `day` when it is a best from before LifeOS. */
export const timedResult = pgTable(
  'timed_result',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    workoutId: uuid('workout_id').references(() => timedSession.workoutId, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }),
    /** 0 is a run's or a sim's whole time. The rest of a sim are 1 to 16, in race order. */
    position: integer('position').notNull(),
    event: timedEventEnum('event').notNull(),
    metres: integer('metres'),
    reps: integer('reps'),
    weightKg: doublePrecision('weight_kg'),
    division: divisionEnum('division'),
    seconds: integer('seconds').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('timed_result_user_idx').on(t.userId),
    index('timed_result_workout_idx').on(t.workoutId),
    check('timed_result_workout_or_day', sql`(${t.workoutId} is null) <> (${t.day} is null)`),
  ],
);

export const restaurant = pgTable(
  'restaurant',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    name: text('name').notNull(),
    normName: text('norm_name').notNull(),
    // What the owner last typed to find the place, so an area or a confirmed misspelling opens the saved menu.
    typedName: text('typed_name'),
    menuReadAt: timestamp('menu_read_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [unique('restaurant_user_name_unique').on(t.userId, t.normName)],
);

export const restaurantDish = pgTable(
  'restaurant_dish',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    normName: text('norm_name').notNull(),
    comesWith: text('comes_with'),
    type: dishTypeEnum('type').notNull(),
    kcal: doublePrecision('kcal').notNull(),
    proteinG: doublePrecision('protein_g').notNull(),
    carbsG: doublePrecision('carbs_g').notNull(),
    fatG: doublePrecision('fat_g').notNull(),
    fibreG: doublePrecision('fibre_g'),
    basis: dishBasisEnum('basis').notNull(),
    // The menu figure that looked wrong and was set aside, kept so the page can say so.
    rejectedKcal: doublePrecision('rejected_kcal'),
    sourceUrl: text('source_url'),
    hidden: boolean('hidden').notNull().default(false),
    addedByOwner: boolean('added_by_owner').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('restaurant_dish_name_unique').on(t.restaurantId, t.normName)],
);

/** App tables plus Better Auth tables: the schema passed to drizzle() and used by `Db`. */
export const schema = {
  ...authSchema,
  profile,
  weighIn,
  goal,
  planWeek,
  ingredient,
  product,
  priceHistory,
  ingredientProduct,
  shopMark,
  priceRun,
  shopCategory,
  recipe,
  recipeLine,
  eater,
  planItem,
  planItemEater,
  foodLog,
  foodLogLine,
  plannedWorkout,
  weeklyNumber,
  manualWorkout,
  exercise,
  gymSession,
  gymSet,
  earlierBest,
  restaurant,
  restaurantDish,
};
