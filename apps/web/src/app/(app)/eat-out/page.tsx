import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import type { Db } from '@/db/client';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { EatOutScreen } from '@/components/eat-out/eat-out-screen';
import { FindRestaurant } from '@/components/eat-out/find-restaurant';
import { BackIcon } from '@/components/icons';
import { ProfileGate } from '@/components/profile-gate';
import { pagePad, pageTitle, sectionTitle } from '@/components/ui';
import { OfflineNote } from '@/components/week/plan-slot';
import { logDayFor, weekStartOf } from '@/domain/dates';
import { restaurantKey } from '@/domain/dish-figures';
import type { RestaurantView } from '@/domain/eating-out';
import { loadEatOutDay } from '@/server/eat-out/day';
import { checkRestaurantName, findRestaurant, loadRestaurant, recentRestaurants } from '@/server/eat-out/menus';
import { NotFoundError, ValidationError } from '@/server/errors';
import { loadWeekForecast } from '@/server/week';

// A first lookup is three AI requests under one 45 second limit, so the actions need more than the default.
export const maxDuration = 60;

type Params = { r?: string | string[]; name?: string | string[] };

function Header() {
  return (
    <header className="flex items-center gap-2">
      <Link
        href="/today"
        aria-label="Back to Today"
        className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken"
      >
        <BackIcon size={22} />
      </Link>
      <h1 className={pageTitle}>Eating out</h1>
    </header>
  );
}

/** A saved restaurant of this owner's, or null for anything else. Opening it is not a use. */
async function savedRestaurant(db: Db, userId: string, id: string): Promise<RestaurantView | null> {
  try {
    return await loadRestaurant(db, userId, id);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) return null;
    throw err;
  }
}

function typedName(name: string): string | null {
  try {
    return checkRestaurantName(name);
  } catch (err) {
    if (err instanceof ValidationError) return null;
    throw err;
  }
}

/** The restaurant the address asks for: saved by id, or a typed name with no menu found. */
async function restaurantFor(db: Db, userId: string, params: Params): Promise<RestaurantView | null> {
  if (params.r !== undefined) {
    const found = typeof params.r === 'string' ? await savedRestaurant(db, userId, params.r) : null;
    if (!found) redirect('/eat-out');
    return found;
  }
  if (params.name !== undefined) {
    const name = typeof params.name === 'string' ? typedName(params.name) : null;
    if (name === null) redirect('/eat-out');
    const savedId = await findRestaurant(db, userId, name);
    if (savedId !== null) redirect(`/eat-out?r=${savedId}`);
    return { id: null, name, menuDay: null, dishes: [] };
  }
  return null;
}

export default async function EatOutPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const [params, week] = await Promise.all([searchParams, loadWeekForecast(db, userId, weekStartOf(today), now)]);

  if (week.status !== 'ok') {
    return (
      <>
        <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
          <Header />
          <ProfileGate />
        </main>
        <DayWatch renderedDay={today} />
        <BottomTabs active="today" />
      </>
    );
  }

  const restaurant = await restaurantFor(db, userId, params);
  // The goal intake is the figure Today and Week use, with the minimum beside it. Both stay on
  // the server side of every AI request.
  const [day, recent] = await Promise.all([
    loadEatOutDay(db, userId, week.forecast.goalIntake, week.forecast.minimumKcal, now),
    recentRestaurants(db, userId),
  ]);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <Header />
        <OfflineNote />
        {/* Keyed by the restaurant, so an old error does not follow the owner to another one. */}
        <FindRestaurant
          key={restaurant === null ? 'none' : (restaurant.id ?? `typed:${restaurant.name}`)}
          initialText={restaurant?.id === null ? restaurant.name : ''}
        />

        {recent.length > 0 && (
          <section aria-labelledby="recent-title" className="-mt-2 flex flex-col gap-2">
            <h2 id="recent-title" className={sectionTitle}>
              Recent
            </h2>
            <ul className="flex flex-wrap gap-2">
              {recent.map((r) => (
                <li key={r.id} className="min-w-0">
                  <Link
                    href={`/eat-out?r=${r.id}`}
                    aria-current={restaurant?.id === r.id ? 'page' : undefined}
                    className="inline-flex min-h-11 max-w-full min-w-11 items-center justify-center rounded-full bg-panel px-4 text-sm font-bold text-ink hover:bg-sunken aria-[current=page]:bg-ink aria-[current=page]:text-white"
                  >
                    <span className="truncate">{r.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {restaurant && (
          // Keyed by the restaurant's name key, so a typed restaurant that is saved keeps its
          // checked dishes. A new log day resets the meal inside, keeping any refused log's error.
          <EatOutScreen
            key={restaurantKey(restaurant.name)}
            restaurant={restaurant}
            day={day}
            unit={week.energyUnit}
          />
        )}
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="today" />
    </>
  );
}
