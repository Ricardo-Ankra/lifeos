'use client';

import Link from 'next/link';
import type { EnergyUnit } from '@/domain/energy';
import { logRecipeAction } from '@/app/(app)/today/actions';
import { AddFoodForm, EntryForm } from './entry-forms';
import { MealPicker, type RecipeOption } from './meal-picker';
import { MoreDetail } from './more-detail';
import { TypedFood } from './typed-food';
import { noteText, secondaryButton, sectionTitle } from './ui';

export type { RecipeOption } from './meal-picker';

/** Logs a saved meal: pick it (most recently logged first), choose portions, done. */
function SavedMealForm({ recipes, unit, defaultDay }: { recipes: RecipeOption[]; unit: EnergyUnit; defaultDay: string }) {
  return (
    <EntryForm
      key={defaultDay}
      label="Log a saved meal"
      action={logRecipeAction}
      initial={{ portions: '1', day: defaultDay }}
      submitLabel="Log meal"
    >
      {(field, shows, values) => (
        <>
          <MealPicker recipes={recipes} unit={unit} initialId={values.recipeId} />
          {field('portions', 'Portions', { type: 'number', inputMode: 'decimal', step: 0.1, min: 0.1, enterKeyHint: 'done' })}
          <MoreDetail summary="Another day" open={shows(['day'])}>
            {field('day', 'Day', { type: 'date' })}
          </MoreDetail>
        </>
      )}
    </EntryForm>
  );
}

/** The Add food sheet: type what you ate, log a saved meal, or enter kcal yourself. */
export function FoodPanel({
  unit,
  defaultDay,
  recipes,
}: {
  unit: EnergyUnit;
  defaultDay: string;
  recipes: RecipeOption[];
}) {
  return (
    <div className="flex flex-col gap-5">
      <TypedFood unit={unit} day={defaultDay} />

      <section aria-label="Saved meals" className="flex flex-col gap-3">
        <h3 className={sectionTitle}>Log a saved meal</h3>
        {recipes.length > 0 ? (
          <SavedMealForm recipes={recipes} unit={unit} defaultDay={defaultDay} />
        ) : (
          <>
            <p className={noteText}>You have no saved meals yet.</p>
            <Link href="/meals/new" className={`${secondaryButton} self-start`}>
              Build a meal
            </Link>
          </>
        )}
      </section>

      <MoreDetail summary="Enter kcal yourself" open={false}>
        <AddFoodForm unit={unit} defaultDay={defaultDay} />
      </MoreDetail>
    </div>
  );
}
