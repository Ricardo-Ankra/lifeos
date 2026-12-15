'use client';

import Link from 'next/link';
import type { EnergyUnit } from '@/domain/energy';
import { logRecipeAction } from '@/app/(app)/today/actions';
import { AddFoodForm, EntryForm } from './entry-forms';
import { MoreDetail } from './more-detail';
import { TypedFood } from './typed-food';
import { fieldLabel, input, noteText, secondaryButton, sectionTitle } from './ui';

export type RecipeOption = { id: string; name: string; perPortionKcal: number; hasEstimate: boolean };

/** Logs a saved meal: pick it, choose portions, done. */
function SavedMealForm({ recipes, defaultDay }: { recipes: RecipeOption[]; defaultDay: string }) {
  return (
    <EntryForm
      key={defaultDay}
      label="Log a saved meal"
      action={logRecipeAction}
      initial={{ recipeId: recipes[0].id, portions: '1', day: defaultDay }}
      submitLabel="Log meal"
    >
      {(field, shows, values) => (
        <>
          <label className={fieldLabel}>
            Meal
            <select name="recipeId" defaultValue={values.recipeId} className={input}>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          {field('portions', 'Portions', { type: 'number', inputMode: 'decimal', step: 0.5, enterKeyHint: 'done' })}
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
      <TypedFood unit={unit} />

      <section aria-label="Saved meals" className="flex flex-col gap-3">
        <h3 className={sectionTitle}>Log a saved meal</h3>
        {recipes.length > 0 ? (
          <SavedMealForm recipes={recipes} defaultDay={defaultDay} />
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
