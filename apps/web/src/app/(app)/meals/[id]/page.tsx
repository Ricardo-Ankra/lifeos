import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { BackIcon } from '@/components/icons';
import { NutritionSummary } from '@/components/meals/nutrition-summary';
import { RecipeActions } from '@/components/meals/recipe-actions';
import { RecipeLines } from '@/components/meals/recipe-lines';
import { RecipeForm } from '@/components/meals/recipe-form';
import { noteText, pagePad, pageTitle, quietButton } from '@/components/ui';
import { NotFoundError, ValidationError } from '@/server/errors';
import { countPlanItemsForRecipe } from '@/server/plan';
import { getProfile } from '@/server/profile';
import { getRecipe, type RecipeView } from '@/server/recipes';

export default async function MealPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string | string[] }>;
}) {
  const { userId } = await requireOwner();
  const [{ id }, { edit }] = await Promise.all([params, searchParams]);
  const db = getDb();
  let recipe: RecipeView;
  try {
    recipe = await getRecipe(db, userId, id);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) notFound();
    throw err;
  }
  const [{ energyUnit: unit }, planned] = await Promise.all([
    getProfile(db, userId),
    countPlanItemsForRecipe(db, userId, recipe.id),
  ]);
  const editing = edit === '1';

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/meals" aria-label="Back to Meals" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <div className="min-w-0">
            <h1 className={`${pageTitle} truncate`}>{recipe.name}</h1>
            <p className="text-sm font-semibold text-muted">{recipe.portions === 1 ? 'Makes 1 portion' : `Makes ${recipe.portions} portions`}</p>
          </div>
        </header>

        {editing ? (
          <>
            <RecipeForm
              initial={{
                id: recipe.id,
                name: recipe.name,
                portions: String(recipe.portions),
                text: recipe.ingredientText,
                notes: recipe.notes ?? '',
              }}
            />
            <Link href={`/meals/${recipe.id}`} className={`${quietButton} self-center`}>
              Cancel
            </Link>
          </>
        ) : (
          <>
            <RecipeLines lines={recipe.lines} unit={unit} />
            <NutritionSummary
              total={recipe.total}
              perPortion={recipe.perPortion}
              portions={recipe.portions}
              needsFixing={recipe.needsFixing}
              unit={unit}
            />
            {recipe.notes && <p className={noteText}>{recipe.notes}</p>}
            <RecipeActions id={recipe.id} planned={planned} />
          </>
        )}
      </main>
      <BottomTabs active="meals" />
    </>
  );
}
