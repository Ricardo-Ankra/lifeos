import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { EnergyText } from '@/components/energy-text';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { ScanLabel } from '@/components/scan-label';
import { errorText, input, noteText, pagePad, pageTitle, panel, secondaryButton } from '@/components/ui';
import { getProfile } from '@/server/profile';
import { listFoods, type FoodView } from '@/server/my-foods';

function servingText(food: FoodView): string {
  if (food.servingG === null) return '';
  return food.servingName ? ` · serving ${food.servingName}, ${food.servingG} g` : ` · serving ${food.servingG} g`;
}

function FoodRow({ food, unit }: { food: FoodView; unit: 'kcal' | 'kj' }) {
  const badge = food.source === 'estimate' ? 'estimate' : food.source === 'usda' ? null : 'label';
  return (
    <Link
      href={`/meals/foods/${food.id}`}
      className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 hover:bg-ground"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] font-bold">
          {food.name}
          {food.state !== 'na' && ` (${food.state})`}
        </span>
        <span className="block text-xs font-semibold text-muted">per 100 g{servingText(food)}</span>
      </span>
      {badge && <span className="rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-muted">{badge}</span>}
      <span className="shrink-0 text-right text-[0.9375rem] font-bold">
        <EnergyText kcal={food.per100g.kcal} unit={unit} />
      </span>
      <ChevronIcon size={16} className="shrink-0 text-muted" />
    </Link>
  );
}

export default async function MyFoodsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; saved?: string | string[] }>;
}) {
  const { userId } = await requireOwner();
  const db = getDb();
  const [foods, { energyUnit: unit }, params] = await Promise.all([listFoods(db, userId), getProfile(db, userId), searchParams]);
  const q = (typeof params.q === 'string' ? params.q : '').trim().toLowerCase();
  const shown = q ? foods.filter((f) => f.name.toLowerCase().includes(q)) : foods;
  const savedId = typeof params.saved === 'string' ? params.saved : '';
  const saved = savedId ? foods.find((f) => f.id === savedId) : undefined;

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/meals" aria-label="Back to Meals" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <h1 className={pageTitle}>My foods</h1>
        </header>

        <ScanLabel unit={unit} />

        {saved && (
          <>
            <p role="status" className="text-sm font-semibold text-muted">
              Saved {saved.name}.
            </p>
            <section aria-label="Just saved" className={`${panel} px-5 py-3`}>
              <h2 className="text-xs font-bold uppercase tracking-wide text-muted">Just saved</h2>
              <FoodRow food={saved} unit={unit} />
            </section>
          </>
        )}

        <form method="get" role="search" aria-label="Search foods" className="flex gap-2">
          <input name="q" type="search" defaultValue={q} placeholder="Search by name" aria-label="Search foods" className={input} />
          <button type="submit" className={secondaryButton}>
            Search
          </button>
        </form>

        {foods.length === 0 ? (
          <p className={`${panel} px-5 py-4 ${noteText}`}>No foods yet. Scan a label, or log food and LifeOS saves what it works out.</p>
        ) : shown.length === 0 ? (
          <p className={errorText}>No food matches “{q}”.</p>
        ) : (
          <ul aria-label="Foods" className={`${panel} px-5 py-1`}>
            {shown.map((f) => (
              <li key={f.id} className="border-t border-line first:border-t-0">
                <FoodRow food={f} unit={unit} />
              </li>
            ))}
          </ul>
        )}
      </main>
      <BottomTabs active="meals" />
    </>
  );
}
