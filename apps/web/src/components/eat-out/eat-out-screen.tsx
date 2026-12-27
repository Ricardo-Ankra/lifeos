'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { acceptMenuAction, logDishAction, refreshMenuAction, type LookupAnswer } from '@/app/(app)/eat-out/actions';
import { formatShortDay } from '@/domain/dates';
import { dishNote, restaurantKey } from '@/domain/dish-figures';
import {
  leftToday,
  mealRoom,
  minimumGap,
  minimumText,
  pickDishes,
  replaceable,
  roomText,
  type DishView,
  type EatOutDay,
  type PlannedMeal,
  type RestaurantView,
} from '@/domain/eating-out';
import type { EnergyUnit } from '@/domain/energy';
import type { Slot } from '@/domain/forecast';
import { SLOT_NAMES, SLOTS } from '@/domain/plan';
import type { DishRef } from '@/server/eat-out/dishes';
import type { MenuDraft } from '@/server/eat-out/menus';
import { SOMETHING_WRONG } from '@/server/errors';
import { MoreDetail } from '../more-detail';
import { errorText, fieldLabel, input, noteText, panel, quietButton, sectionTitle } from '../ui';
import { useOnline } from '../use-online';
import { CheckDishes, type Lighter } from './check-dishes';
import { DishCard } from './dish-card';
import { BringBack, DishMore } from './dish-more';
import { askSafely, DidYouMean, LookingUp, noMenuText } from './find-restaurant';

const NONE_FIT = 'Nothing here fits this meal. These are the lightest.';

/** "A", "A and B", "A, B and C". */
function joinNames(meals: PlannedMeal[]): string {
  const names = meals.map((m) => m.name);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** When the menu was read, with Refresh; or no menu yet, with Look again. A typed restaurant has neither. */
function MenuState({
  restaurant,
  online,
  onRefresh,
  onReplaced,
}: {
  restaurant: RestaurantView;
  online: boolean;
  /** Called as the menu is read again, since the dishes on screen may change. */
  onRefresh: () => void;
  /** Called once a new menu is saved in place of the old one. */
  onReplaced: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<MenuDraft | null>(null);
  const [none, setNone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = restaurant.id;

  if (id === null) return <p className={noteText}>{noMenuText(restaurant.name)}</p>;

  const answer = (result: LookupAnswer) => {
    setError(result.status === 'error' ? result.error : null);
    setDraft(result.status === 'confirm' ? result.draft : null);
    setNone(
      result.status === 'none'
        ? `${noMenuText(result.name)}${restaurant.menuDay === null ? '' : ' The saved menu is unchanged.'}`
        : null,
    );
    if (result.status === 'ready') onReplaced();
    // A failure may mean the restaurant is gone, so the page data is read again (an unknown one redirects).
    if (result.status === 'ready' || result.status === 'error') router.refresh();
  };
  const refresh = () => {
    onRefresh();
    start(async () => answer(await askSafely(() => refreshMenuAction(id))));
  };
  const accept = (asked: MenuDraft) => start(async () => answer(await askSafely(() => acceptMenuAction(asked, id))));
  const off = pending || !online;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-1">
        <span className="text-sm font-semibold text-muted">
          {restaurant.menuDay === null ? 'No menu found yet' : `menu saved ${formatShortDay(restaurant.menuDay)}`}
        </span>
        <button type="button" disabled={off} onClick={refresh} className={`${quietButton} -my-1 disabled:cursor-not-allowed disabled:opacity-55`}>
          {restaurant.menuDay === null ? 'Look again' : 'Refresh'}
        </button>
      </div>
      {pending && <LookingUp />}
      {none && (
        <p role="status" className={noteText}>
          {none}
        </p>
      )}
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
      {draft && (
        <DidYouMean name={draft.foundName} onYes={() => accept(draft)} onNo={() => setDraft(null)} pending={pending} online={online} />
      )}
    </div>
  );
}

/** "[x] Replaces ...": the planned meals in this slot that the restaurant meal takes the place of. */
function ReplacesChip({ meals, checked, onChange }: { meals: PlannedMeal[]; checked: boolean; onChange: (on: boolean) => void }) {
  const label = `Replaces ${joinNames(meals)}`;
  return (
    <label className="relative flex min-h-12 items-center gap-2.5 rounded-2xl px-4 py-2 text-sm leading-5 font-bold text-ink ring-[1.5px] ring-line ring-inset transition-colors has-checked:bg-ink has-checked:text-white has-checked:ring-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        className="absolute inset-0 cursor-pointer appearance-none rounded-2xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink"
      />
      <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-md ring-2 ring-current ring-inset">
        {checked ? '✓' : ''}
      </span>
      <span>{label}</span>
    </label>
  );
}

/**
 * A restaurant, saved or only typed: the meal, what it leaves room for, and three dishes to order.
 * Everything here is worked out in the browser from the day and the saved dishes.
 */
export function EatOutScreen({ restaurant, day, unit }: { restaurant: RestaurantView; day: EatOutDay; unit: EnergyUnit }) {
  const router = useRouter();
  const online = useOnline();
  const titleId = useId();
  const mealId = useId();
  const [meal, setMeal] = useState<Slot>(day.startMeal);
  const [replace, setReplace] = useState(true);
  // A new log day starts again from its own meal. The screen is not remounted for it, so a
  // refused log's error, read again just as the day turns over, stays in view.
  const [mealDay, setMealDay] = useState(day.day);
  if (mealDay !== day.day) {
    setMealDay(day.day);
    setMeal(day.startMeal);
    setReplace(true);
  }
  /** The last refused log, by where it was asked: `pick:`, `rest:` or `check:`. */
  const [logError, setLogError] = useState<{ key: string; message: string } | null>(null);
  const [logging, startLog] = useTransition();
  /** Counts menus read again, so dishes checked against the old menu are cleared. */
  const [menuRound, setMenuRound] = useState(0);

  const toReplace = replaceable(day, meal);
  const replacing = replace ? toReplace.map((p) => p.id) : [];
  const room = mealRoom(day, meal, replacing);
  const left = leftToday(day, replacing);
  const gap = minimumGap(day);
  const { picks, noneFit } = pickDishes(restaurant.dishes, room.kcal);
  const pickIds = new Set(picks.map((d) => d.id));
  // The rest of the saved menu, hidden dishes last.
  const others = restaurant.dishes
    .filter((d) => !pickIds.has(d.id))
    .sort((a, b) => Number(a.hidden) - Number(b.hidden));
  const roomLine = roomText(room, meal, unit);
  const minimumLine = minimumText(day, unit);
  const where = restaurant.id === null ? { name: restaurant.name } : { id: restaurant.id };
  const shownKeys = new Set([...picks.map((d) => `pick:${d.id}`), ...others.map((d) => `rest:${d.id}`)]);
  // After a refused log the page data is read again, which can drop or replace the dish that
  // failed (gone from the menu, or a changed plan changing the picks). Its error then shows here.
  // Checked rows stay until the next check, which clears the error.
  const orphanError =
    logError && !logError.key.startsWith('check:') && !shownKeys.has(logError.key) ? logError.message : null;
  const errorFor = (key: string) => (logError?.key === key ? logError.message : null);
  const clearLogError = () => setLogError(null);

  const changeMeal = (next: Slot) => {
    setMeal(next);
    setReplace(true);
    setLogError(null);
  };

  const log = (key: string, dish: DishRef, lighter: Lighter | null) =>
    startLog(async () => {
      let result: { error?: string };
      try {
        result = await logDishAction({ where, dish, lighter, replacing });
      } catch {
        result = { error: SOMETHING_WRONG };
      }
      if (result.error) {
        setLogError({ key, message: result.error });
        router.refresh();
        return;
      }
      setLogError(null);
      router.push('/today');
    });

  /** A saved dish of this restaurant, in the picks or the rest of the menu. */
  const card = (dish: DishView, key: string, hideable: boolean) => (
    <DishCard
      key={key}
      name={dish.name}
      comesWith={dish.comesWith}
      figure={dish.figure}
      leftKcal={left}
      minimumGapKcal={gap}
      kind={day.kind}
      unit={unit}
      onLog={() => log(key, { dishId: dish.id }, null)}
      pending={logging || !online}
      error={errorFor(key)}
    >
      {dish.hidden && <BringBack dishId={dish.id} online={online} />}
      <DishMore
        name={dish.name}
        where={where}
        dish={{ dishId: dish.id }}
        figure={dish.figure}
        rejectedKcal={dish.rejectedKcal}
        note={dishNote(restaurant.name, dish.basis, dish.sourceUrl)}
        sourceUrl={dish.sourceUrl}
        unit={unit}
        online={online}
        hideable={hideable}
      />
    </DishCard>
  );

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-5">
      <div className={`${panel} flex flex-col gap-4 p-5`}>
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-xl leading-7 font-bold tracking-[-0.01em] break-words">
            {restaurant.name}
          </h2>
          <MenuState
            restaurant={restaurant}
            online={online}
            onRefresh={clearLogError}
            onReplaced={() => setMenuRound((n) => n + 1)}
          />
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={mealId} className={fieldLabel}>
              Meal
            </label>
            <select
              id={mealId}
              value={meal}
              onChange={(e) => changeMeal(e.target.value as Slot)}
              className={`${input} w-40`}
            >
              {SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {SLOT_NAMES[slot]}
                </option>
              ))}
            </select>
          </div>
          {toReplace.length > 0 && <ReplacesChip meals={toReplace} checked={replace} onChange={setReplace} />}
        </div>

        {(roomLine || minimumLine) && (
          <div className="flex flex-col gap-1">
            {roomLine && <p className="text-[0.9375rem] leading-5 font-semibold">{roomLine}</p>}
            {minimumLine && <p className={noteText}>{minimumLine}</p>}
          </div>
        )}
        {orphanError && (
          <p role="alert" className={errorText}>
            {orphanError}
          </p>
        )}
      </div>

      {(picks.length > 0 || others.length > 0) && (
        <section
          aria-labelledby={picks.length > 0 ? `${titleId}-picks` : undefined}
          aria-label={picks.length > 0 ? undefined : 'The menu'}
          className={`${panel} px-5 pt-4 pb-2`}
        >
          {picks.length > 0 && (
            <>
              <h3 id={`${titleId}-picks`} className={sectionTitle}>
                {noneFit ? NONE_FIT : 'Order one of these'}
              </h3>
              <ul aria-label="Dishes to order">{picks.map((dish) => card(dish, `pick:${dish.id}`, true))}</ul>
            </>
          )}
          {others.length > 0 && (
            <div className="border-t border-line pt-2 pb-2">
              <MoreDetail summary="See the rest of the menu" open={false}>
                <ul aria-label="Rest of the menu">{others.map((dish) => card(dish, `rest:${dish.id}`, false))}</ul>
              </MoreDetail>
            </div>
          )}
        </section>
      )}

      {/* Check results belong to one restaurant, and stay when a typed one is saved. */}
      <CheckDishes
        key={restaurantKey(restaurant.name)}
        restaurant={restaurant}
        where={where}
        unit={unit}
        leftKcal={left}
        minimumGapKcal={gap}
        kind={day.kind}
        online={online}
        logging={logging}
        onLog={log}
        logError={errorFor}
        onCheck={clearLogError}
        menuRound={menuRound}
      />
    </section>
  );
}
