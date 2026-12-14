import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import * as authSchema from './auth-schema';
import { user } from './auth-schema';

export * from './auth-schema';

export const sexEnum = pgEnum('sex', ['male', 'female']);
export const energyUnitEnum = pgEnum('energy_unit', ['kcal', 'kj']);
export const foodSourceEnum = pgEnum('food_source', ['manual', 'planned', 'text', 'cheat']);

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
  goalKgPerWeek: doublePrecision('goal_kg_per_week').notNull().default(1.0),
  ownerFloorKcal: integer('owner_floor_kcal'),
  // Null macro targets mean "use the default".
  proteinG: integer('protein_g'),
  fatG: integer('fat_g'),
  carbsG: integer('carbs_g'),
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
    createdAt: createdAt(),
  },
  (t) => [unique('weigh_in_user_day_unique').on(t.userId, t.day)],
);

export const planWeek = pgTable(
  'plan_week',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: userId(),
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    carryInKcal: integer('carry_in_kcal').notNull().default(0),
    carryNote: text('carry_note'),
  },
  (t) => [unique('plan_week_user_week_unique').on(t.userId, t.weekStart)],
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
    // Exactly what the owner typed, so a kJ entry still shows as typed after an edit.
    enteredUnit: energyUnitEnum('entered_unit').notNull(),
    enteredValue: doublePrecision('entered_value').notNull(),
    isEstimate: boolean('is_estimate').notNull().default(false),
    sourceNote: text('source_note'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('food_log_user_day_idx').on(t.userId, t.day)],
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
    isEstimate: boolean('is_estimate').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('manual_workout_user_day_idx').on(t.userId, t.day)],
);

/** App tables plus Better Auth tables: the schema passed to drizzle() and used by `Db`. */
export const schema = {
  ...authSchema,
  profile,
  weighIn,
  planWeek,
  foodLog,
  manualWorkout,
};
