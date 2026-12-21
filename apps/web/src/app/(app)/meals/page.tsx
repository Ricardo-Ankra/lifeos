import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { EnergyText } from '@/components/energy-text';
import { ChevronIcon, PlusIcon } from '@/components/icons';
import { SettingsLink } from '@/components/settings-link';
import { errorText, input, noteText, pagePad, pageTitle, panel, primaryButton, secondaryButton } from '@/components/ui';
import { getProfile } from '@/server/profile';
import { listRecipes } from '@/server/recipes';

const FILTER_AFTER = 10;

export default async function MealsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { userId } = await requireOwner();
  const db = getDb();
  const [recipes, { energyUnit: unit }, params] = await Promise.all([
    listRecipes(db, userId),
    getProfile(db, userId),
    searchParams,
  ]);
  const q = (typeof params.q === 'string' ? params.q : '').trim().toLowerCase();
  const shown = q ? recipes.filter((r) => r.name.toLowerCase().includes(q)) : recipes;

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <header className="flex items-center justify-between gap-3">
          <h1 className={pageTitle}>Meals</h1>
          <div className="flex items-center gap-2">
            <Link href="/meals/foods" className={secondaryButton}>
              My foods
            </Link>
            <Link href="/meals/new" className={`${primaryButton} gap-1.5`}>
              <PlusIcon size={18} />
              New meal
            </Link>
            <SettingsLink from="meals" />
          </div>
        </header>

        {recipes.length > FILTER_AFTER && (
          <form method="get" role="search" aria-label="Filter meals" className="flex gap-2">
            <input name="q" type="search" defaultValue={q} placeholder="Filter by name" aria-label="Filter by name" className={input} />
            <button type="submit" className={secondaryButton}>
              Filter
            </button>
          </form>
        )}

        {recipes.length === 0 ? (
          <p className={`${panel} px-5 py-4 ${noteText}`}>No meals yet. Type a list of ingredients and LifeOS works out the energy.</p>
        ) : shown.length === 0 ? (
          <p className={errorText}>No meal matches “{q}”.</p>
        ) : (
          <ul className={`${panel} px-5 py-1`}>
            {shown.map((r) => (
              <li key={r.id} className="border-t border-line first:border-t-0">
                <Link
                  href={`/meals/${r.id}`}
                  className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 hover:bg-ground"
                >
                  <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-bold">{r.name}</span>
                  {r.hasEstimate && <span className="rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-muted">estimate</span>}
                  <span className="shrink-0 text-right text-[0.9375rem] font-bold">
                    <EnergyText kcal={r.perPortionKcal} unit={unit} />
                    <span className="block text-xs font-semibold text-muted">per portion</span>
                  </span>
                  <ChevronIcon size={16} className="shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <BottomTabs active="meals" />
    </>
  );
}
