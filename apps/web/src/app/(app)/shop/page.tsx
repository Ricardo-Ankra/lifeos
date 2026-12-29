import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { SettingsLink } from '@/components/settings-link';
import { NotOnListRow, ShopLine } from '@/components/shop/shop-line';
import { priceAgeNote, totalText } from '@/components/shop/shop-text';
import { pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { OfflineNote } from '@/components/week/plan-parts';
import { addDays, formatWeekRange, logDayFor, weekStartOf, type Day } from '@/domain/dates';
import { ValidationError } from '@/server/errors';
import { checkPlanWeek } from '@/server/plan';
import { loadShoppingList, rawCandidates } from '@/server/shop/list';

// For this page's actions: robots, sitemap and 3 categories at up to 21 s each (15 s timeout plus 6 s gap) is well over the default when Woolworths is slow, and the AI pick is up to 20 s.
export const maxDuration = 60;

/** The Monday asked for, or null when it is not a Monday inside the planning window. */
function plannableWeek(start: string, now: Date): Day | null {
  try {
    return checkPlanWeek(start, now);
  } catch (err) {
    if (err instanceof ValidationError) return null;
    throw err;
  }
}

const arrow = 'grid size-11 place-items-center rounded-full bg-panel text-ink hover:bg-sunken';

function Header({ weekStart, now, lastRefresh }: { weekStart: Day; now: Date; lastRefresh: Date | null }) {
  const link = (start: Day, label: string, icon: React.ReactNode) =>
    plannableWeek(start, now) ? (
      <Link href={`/shop?week=${start}`} aria-label={label} className={arrow}>
        {icon}
      </Link>
    ) : (
      <span aria-hidden="true" className="size-11" />
    );
  const note = priceAgeNote(lastRefresh, now);
  return (
    <header className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className={pageTitle}>Shop</h1>
          <p className="text-sm font-semibold text-muted">{formatWeekRange(weekStart)}</p>
        </div>
        <div className="flex gap-2">
          {link(addDays(weekStart, -7), 'Previous week', <BackIcon size={22} />)}
          {link(addDays(weekStart, 7), 'Next week', <ChevronIcon size={22} />)}
          <SettingsLink from="shop" />
        </div>
      </div>
      {note && <p className={`text-sm font-semibold ${note.warn ? 'text-coral-ink' : 'text-muted'}`}>{note.text}</p>}
    </header>
  );
}

export default async function ShopPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { userId } = await requireOwner();
  const db = getDb();
  const now = new Date();
  const today = logDayFor(now);
  const params = await searchParams;

  let weekStart = weekStartOf(today);
  if (params.week !== undefined) {
    const asked = typeof params.week === 'string' ? plannableWeek(params.week, now) : null;
    if (!asked) redirect('/shop');
    weekStart = asked;
  }

  const list = await loadShoppingList(db, userId, weekStart, now);
  // Raw ingredients to offer for each cooked line waiting for a raw weight.
  const cookedIds = [
    ...new Set(list.notOnList.filter((n) => n.kind === 'set-raw-weight').map((n) => n.ingredientId)),
  ].filter((id): id is string => id !== null);
  const choices = new Map(
    await Promise.all(cookedIds.map(async (id) => [id, await rawCandidates(db, userId, id)] as const)),
  );

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <Header weekStart={weekStart} now={now} lastRefresh={list.lastRefresh} />
        <OfflineNote />

        {!list.hasMeals ? (
          <p className={`${panel} px-5 py-3`}>
            <Link
              href={`/week?start=${weekStart}`}
              className="inline-flex min-h-11 items-center text-[0.9375rem] font-bold text-ink underline underline-offset-4"
            >
              Plan meals on the Week tab first.
            </Link>
          </p>
        ) : (
          <>
            {list.groups.map((group) => {
              const titleId = `aisle-${group.aisle.replace(/[^a-z]+/gi, '-').toLowerCase()}`;
              return (
                <section key={group.aisle} aria-labelledby={titleId} className={`${panel} px-5 pt-2 pb-1`}>
                  <h2 id={titleId} className={`${sectionTitle} flex min-h-11 items-center`}>
                    {group.aisle}
                  </h2>
                  <ul>
                    {group.lines.map((line) => (
                      <ShopLine key={line.ingredientId} line={line} weekStart={weekStart} now={now.getTime()} />
                    ))}
                  </ul>
                </section>
              );
            })}

            {list.notOnList.length > 0 && (
              <section aria-labelledby="not-on-list" className={`${panel} px-5 pt-2 pb-1`}>
                <h2 id="not-on-list" className={`${sectionTitle} flex min-h-11 items-center`}>
                  Not on the list ({list.notOnList.length})
                </h2>
                <ul>
                  {list.notOnList.map((entry) => (
                    <NotOnListRow
                      key={`${entry.kind}|${entry.recipeName}|${entry.text}|${entry.ingredientId ?? ''}`}
                      entry={entry}
                      choices={(entry.ingredientId && choices.get(entry.ingredientId)) || []}
                    />
                  ))}
                </ul>
              </section>
            )}

            <p data-testid="shop-total" className={`${panel} px-5 py-4 text-base font-bold`}>
              {totalText(list.totalCents, list.notPriced)}
            </p>
          </>
        )}
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="shop" />
    </>
  );
}
