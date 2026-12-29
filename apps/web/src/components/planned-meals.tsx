'use client';

import { useState, useTransition } from 'react';
import { confirmPlanItemAction, undoConfirmAction, unskipPlanItemAction } from '@/app/(app)/week/actions';
import type { Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import { SLOT_NAMES, SLOTS } from '@/domain/plan';
import type { EaterView } from '@/server/eaters';
import type { PlanItemView } from '@/server/plan';
import { EnergyText } from './energy-text';
import { useOfflineQueue } from './offline-queue';
import { errorText, panel, primaryPair, secondaryPair, sectionTitle } from './ui';
import { OfflineNote, WaitingToSync } from './week/plan-parts';
import { PlanItemPanel } from './week/plan-slot';
import { useOnline } from './use-online';

function PlannedRow({
  item,
  eaters,
  unit,
  today,
}: {
  item: PlanItemView;
  eaters: EaterView[];
  unit: EnergyUnit;
  today: Day;
}) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const queue = useOfflineQueue();
  const waiting = queue.pending(item.id);
  const off = pending || !online;
  const planned = item.status === 'planned';

  const run = (change: () => Promise<{ error?: string } | null>) =>
    start(async () => {
      const result = await change();
      setError(result?.error ?? null);
    });

  return (
    <li className="border-t border-line first:border-t-0">
      <div className="flex min-h-16 items-center gap-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.9375rem] leading-5 font-bold">{item.recipeName}</p>
          <p className="text-xs leading-5 font-semibold text-muted">
            {item.owner && <EnergyText kcal={item.owner.kcal} unit={unit} />}
            {!planned && (
              <span
                className={`ml-2 rounded-full px-2 py-0.5 text-xs font-bold ${
                  item.status === 'confirmed' ? 'bg-mint-soft text-mint-ink' : 'bg-sunken text-muted'
                }`}
              >
                {item.status === 'confirmed' ? 'Logged' : 'Skipped'}
              </span>
            )}
            {waiting && (
              <span className="ml-2">
                <WaitingToSync />
              </span>
            )}
          </p>
        </div>
        {planned ? (
          <>
            <button
              type="button"
              // Works offline too: the confirm waits in the queue until the connection returns.
              disabled={pending || waiting}
              onClick={() =>
                run(() => queue.sendOrQueue({ kind: 'confirm', planItemId: item.id }, () => confirmPlanItemAction(item.id)))
              }
              className={`${primaryPair} min-h-11`}
            >
              Confirm
            </button>
            <button
              type="button"
              aria-label={`More for ${item.recipeName}`}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="grid size-11 shrink-0 place-items-center rounded-full text-lg font-bold text-ink hover:bg-sunken"
            >
              <span aria-hidden="true">⋯</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={off}
            onClick={() => run(() => (item.status === 'confirmed' ? undoConfirmAction(item.id) : unskipPlanItemAction(item.id)))}
            className={`${secondaryPair} min-h-11`}
          >
            Undo
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={`${errorText} pb-2`}>
          {error}
        </p>
      )}
      {open && planned && (
        <PlanItemPanel item={item} eaters={eaters} unit={unit} today={today} onDone={() => setOpen(false)} />
      )}
    </li>
  );
}

/** Today's planned meals for the owner: one tap confirms, the more button opens the full panel. */
export function PlannedMeals({
  items,
  eaters,
  unit,
  today,
}: {
  items: PlanItemView[];
  eaters: EaterView[];
  unit: EnergyUnit;
  today: Day;
}) {
  const mine = items.filter((i) => i.ownerEats);
  if (mine.length === 0) return null;
  return (
    <section aria-labelledby="planned-title" className={`${panel} px-5 pt-4 pb-2`}>
      <h2 id="planned-title" className={`${sectionTitle} pb-1`}>
        Planned
      </h2>
      <OfflineNote />
      {SLOTS.map((slot) => {
        const rows = mine.filter((i) => i.slot === slot);
        if (rows.length === 0) return null;
        return (
          <div key={slot} role="group" aria-label={SLOT_NAMES[slot]} className="pt-2">
            <h3 className="text-xs font-bold tracking-wide text-muted uppercase">{SLOT_NAMES[slot]}</h3>
            <ul>
              {rows.map((item) => (
                // Keyed by status too, so a confirm or skip closes the row's panel for good.
                <PlannedRow key={`${item.id}:${item.status}`} item={item} eaters={eaters} unit={unit} today={today} />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
