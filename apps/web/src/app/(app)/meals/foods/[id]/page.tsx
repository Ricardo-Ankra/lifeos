import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { FoodForm } from '@/components/foods/food-form';
import { BackIcon } from '@/components/icons';
import { pagePad, pageTitle } from '@/components/ui';
import { NotFoundError, ValidationError } from '@/server/errors';
import { foodUsedIn, getFood, usedInMessage, type FoodView } from '@/server/my-foods';
import { getProfile } from '@/server/profile';

export default async function FoodPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await requireOwner();
  const { id } = await params;
  const db = getDb();
  let food: FoodView;
  try {
    food = await getFood(db, userId, id);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) notFound();
    throw err;
  }
  const [{ energyUnit: unit }, usedIn] = await Promise.all([getProfile(db, userId), foodUsedIn(db, userId, food.id)]);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/meals/foods" aria-label="Back to My foods" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <div className="min-w-0">
            <h1 className={`${pageTitle} truncate`}>{food.name}</h1>
            {food.state !== 'na' && <p className="text-sm font-semibold text-muted">{food.state}</p>}
          </div>
        </header>

        <FoodForm
          unit={unit}
          food={food}
          usedInMessage={usedIn.length > 0 ? usedInMessage(usedIn) : null}
        />
      </main>
      <BottomTabs active="meals" />
    </>
  );
}
