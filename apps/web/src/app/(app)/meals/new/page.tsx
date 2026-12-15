import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { BottomTabs } from '@/components/bottom-tabs';
import { BackIcon } from '@/components/icons';
import { RecipeForm } from '@/components/meals/recipe-form';
import { pagePad, pageTitle } from '@/components/ui';

export default async function NewMealPage() {
  await requireOwner();
  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/meals" aria-label="Back to Meals" className="-ml-2 grid size-11 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <h1 className={pageTitle}>New meal</h1>
        </header>
        <RecipeForm />
      </main>
      <BottomTabs active="meals" />
    </>
  );
}
