'use client';

import { useOptimistic, useRef, useState, useTransition } from 'react';
import {
  setBoughtAsIsAction,
  setGramsPerItemAction,
  setMarkAction,
  setProductPackAction,
  setRawLinkAction,
  suggestRawYieldAction,
  typePriceAction,
} from '@/app/(app)/shop/actions';
import { formatLogDay, localDay, type Day } from '@/domain/dates';
import { formatQuantity, formatRand } from '@/domain/shopping';
import type { ProductView } from '@/server/shop/catalogue';
import type { ListLine, NotOnList } from '@/server/shop/list';
import { formAlert } from '../entry-state';
import { ChevronIcon } from '../icons';
import { useOfflineQueue } from '../offline-queue';
import { errorText, fieldLabel, input, noteText, primaryButton, quietButton, secondaryPair } from '../ui';
import { useOnline } from '../use-online';
import { WaitingToSync } from '../week/plan-slot';
import { FieldError, panelBox, panelLink, useEntryForm } from './panel-parts';
import { ProductPicker, usePickerSearch } from './product-picker';
import { checkedText, lineName, pickText, wasPriceCents } from './shop-text';

type Panel = 'picker' | 'price' | 'pack' | 'grams';

const PROBLEMS: Record<NonNullable<ListLine['problem']>, { label: string; panel: Panel }> = {
  'pick-product': { label: 'Pick a product', panel: 'picker' },
  'set-pack-size': { label: 'Set pack size', panel: 'pack' },
  'set-grams-per-item': { label: 'Set grams per item', panel: 'grams' },
};

function neededText(line: ListLine): string {
  if (line.unit !== 'each') return formatQuantity(line.needed, line.unit);
  const n = formatQuantity(line.needed, 'each');
  return `${n} ${n === '1' ? 'item' : 'items'}`;
}

/** The typed price for one product, read off the shelf. */
function PriceForm({ product, onDone }: { product: ProductView; onDone: () => void }) {
  const online = useOnline();
  const [state, formAction, pending] = useEntryForm(typePriceAction, onDone);
  const shown = state.values?.price ?? (product.priceCents === null ? '' : (product.priceCents / 100).toFixed(2));
  return (
    <form action={formAction} noValidate aria-label={`Price of ${product.name}`} key={state.values?.price ?? 'new'} className="flex flex-col gap-2">
      <input type="hidden" name="productId" value={product.id} />
      <p className="text-sm leading-5 font-bold">{product.name}</p>
      <div className="flex items-end gap-2">
        <label className={`${fieldLabel} min-w-0 flex-1`}>
          Price (R)
          <input
            name="price"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            max="10000"
            defaultValue={shown}
            aria-invalid={state.errors.price ? true : undefined}
            className={input}
          />
        </label>
        <button type="submit" disabled={pending || !online} className={secondaryPair}>
          {pending ? 'Saving' : 'Save price'}
        </button>
      </div>
      <FieldError message={state.errors.price ?? formAlert(state.errors, ['price'])} />
    </form>
  );
}

/** The pack size for one product, for a name the app could not read a size from. */
function PackForm({ product, onDone }: { product: ProductView; onDone: () => void }) {
  const online = useOnline();
  const [state, formAction, pending] = useEntryForm(setProductPackAction, onDone);
  const kept = state.values;
  return (
    <form
      action={formAction}
      noValidate
      aria-label={`Pack size of ${product.name}`}
      key={kept ? JSON.stringify(kept) : 'new'}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="productId" value={product.id} />
      <p className="text-sm leading-5 font-bold">{product.name}</p>
      <div className="flex items-end gap-2">
        <label className={`${fieldLabel} min-w-0 flex-1`}>
          Pack size
          <input
            name="amount"
            type="number"
            inputMode="decimal"
            step="any"
            min="1"
            max="100000"
            defaultValue={kept?.amount ?? (product.pack ? String(product.pack.amount) : '')}
            aria-invalid={state.errors.amount ? true : undefined}
            className={input}
          />
        </label>
        <label className={`${fieldLabel} w-28`}>
          Unit
          <select name="unit" defaultValue={kept?.unit ?? product.pack?.unit ?? 'g'} className={input}>
            <option value="g">g</option>
            <option value="ml">ml</option>
            <option value="each">items</option>
          </select>
        </label>
      </div>
      <FieldError message={state.errors.amount ?? formAlert(state.errors, ['amount'])} />
      <button type="submit" disabled={pending || !online} className={`${secondaryPair} self-start`}>
        {pending ? 'Saving' : 'Save pack size'}
      </button>
    </form>
  );
}

function GramsForm({ line, onDone }: { line: ListLine; onDone: () => void }) {
  const online = useOnline();
  const [state, formAction, pending] = useEntryForm(setGramsPerItemAction, onDone);
  return (
    <form
      action={formAction}
      noValidate
      aria-label={`Grams per item of ${line.name}`}
      key={state.values?.grams ?? 'new'}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="ingredientId" value={line.ingredientId} />
      <div className="flex items-end gap-2">
        <label className={`${fieldLabel} min-w-0 flex-1`}>
          Grams per item
          <input
            name="grams"
            type="number"
            inputMode="decimal"
            step="any"
            min="1"
            max="2000"
            defaultValue={state.values?.grams ?? ''}
            aria-invalid={state.errors.grams ? true : undefined}
            className={input}
          />
        </label>
        <button type="submit" disabled={pending || !online} className={secondaryPair}>
          {pending ? 'Saving' : 'Save'}
        </button>
      </div>
      <FieldError message={state.errors.grams ?? formAlert(state.errors, ['grams'])} />
    </form>
  );
}

/** A tick drawn as a chip: the box covers the chip, so a tap anywhere on it ticks it. */
function MarkChip({
  label,
  name,
  checked,
  onChange,
}: {
  label: string;
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="relative flex min-h-11 items-center justify-center rounded-2xl px-4 text-sm font-bold text-ink ring-[1.5px] ring-line ring-inset transition-colors has-checked:bg-ink has-checked:text-white has-checked:ring-ink">
      <input
        type="checkbox"
        checked={checked}
        aria-label={name}
        onChange={(e) => onChange(e.target.checked)}
        className="absolute inset-0 cursor-pointer appearance-none rounded-2xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink"
      />
      {label}
    </label>
  );
}

/**
 * One line of the list: the ingredient and how much, the packs and their price, its notes,
 * the bought and already have ticks, and one panel at a time opened in place.
 */
export function ShopLine({ line, weekStart, now }: { line: ListLine; weekStart: Day; now: number }) {
  const online = useOnline();
  const at = new Date(now);
  const [open, setOpen] = useState<Panel | null>(null);
  const picker = usePickerSearch(line.ingredientId);
  const [marks, showMarks] = useOptimistic(
    { ticked: line.ticked, alreadyHave: line.alreadyHave },
    (current, change: { ticked?: boolean; alreadyHave?: boolean }) => ({ ...current, ...change }),
  );
  const [, startMark] = useTransition();
  const [markError, setMarkError] = useState<string | null>(null);
  const queue = useOfflineQueue();
  // A mark made offline shows over the server's until it has synced.
  const queuedMark = queue.queuedMark(weekStart, line.ingredientId);
  const shown = { ...marks, ...queuedMark };

  const toggle = (panel: Panel) => {
    if (open === panel) return setOpen(null);
    setOpen(panel);
    if (panel === 'picker') picker.search();
  };
  const close = () => setOpen(null);
  // Sent now when online; offline it waits in the queue and syncs when the connection returns.
  const saveMark = (change: { ticked?: boolean; alreadyHave?: boolean }) =>
    startMark(async () => {
      showMarks(change);
      setMarkError(null);
      const result = await queue.sendOrQueue(
        { kind: 'mark', weekStart, ingredientId: line.ingredientId, mark: change },
        () => setMarkAction(weekStart, line.ingredientId, change),
      );
      setMarkError(result?.error ?? null);
    });

  const nameId = `shop-line-${line.ingredientId}`;
  const name = lineName(line.name);
  const opener = (panel: Panel) => ({
    onClick: () => toggle(panel),
    'aria-expanded': open === panel,
    disabled: !online && open !== panel,
  });
  const problem = line.problem ? PROBLEMS[line.problem] : null;
  const pickProducts = line.picks.map((p) => p.product);
  const priceProducts = pickProducts.length > 0 ? pickProducts : line.products;
  // Products whose pack size is missing; if every one has a size (in the wrong unit), all of them.
  const unsized = line.products.filter((p) => p.pack === null);
  const packProducts = unsized.length > 0 ? unsized : line.products;
  const was = wasPriceCents(line.picks);
  const oldest = pickProducts.map((p) => p.checkedAt).reduce<Date | null>(
    (min, d) => (d && (!min || d < min) ? d : min),
    null,
  );
  const checked = checkedText(oldest, at);
  const unseen = pickProducts.map((p) => p.notSeenSince).find((d): d is Date => d !== null) ?? null;

  return (
    <li aria-labelledby={nameId} className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0">
      <div className={`flex flex-col gap-1 ${shown.alreadyHave ? 'opacity-60' : ''}`}>
        <div className="flex items-baseline justify-between gap-3">
          <span id={nameId} className={`min-w-0 text-[0.9375rem] leading-5 font-bold ${shown.ticked ? 'text-muted line-through' : ''}`}>
            {name}
          </span>
          <span className="shrink-0 text-sm font-bold text-muted">{neededText(line)}</span>
        </div>

        {problem ? (
          <button type="button" {...opener(problem.panel)} className={panelLink}>
            {problem.label}
            <ChevronIcon size={16} className={`transition-transform duration-200 ${open === problem.panel ? 'rotate-90' : ''}`} />
          </button>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col items-start">
              {line.picks.length > 0 ? (
                line.picks.map((p) => (
                  <button key={p.product.id} type="button" {...opener('picker')} className={`${panelLink} font-semibold`}>
                    {pickText(p.count, p.product.name)}
                  </button>
                ))
              ) : (
                <button type="button" {...opener('picker')} className={`${panelLink} font-semibold`}>
                  {line.products[0]?.name ?? 'Pick a product'}
                </button>
              )}
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 font-semibold text-muted">
                {was !== null && (
                  <>
                    <span className="rounded-full bg-mint-soft px-2 py-0.5 font-bold text-mint-ink">special</span>
                    <span>
                      was <span className="line-through">{formatRand(was)}</span>
                    </span>
                  </>
                )}
                {line.checkPrice && <span className="rounded-full bg-coral-soft px-2 py-0.5 font-bold text-coral-ink">check price</span>}
                {checked && <span className={line.checkPrice ? 'text-coral-ink' : undefined}>{checked}</span>}
                {unseen && <span>not seen since {formatLogDay(localDay(unseen))}</span>}
              </p>
            </div>
            <button
              type="button"
              {...opener('price')}
              className="-mr-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-end gap-1 rounded-full px-2 text-[0.9375rem] font-bold whitespace-nowrap hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55"
            >
              {line.priceCents === null ? (
                <span className="text-sm">Type a price</span>
              ) : (
                <>
                  {line.estimate && <span className="text-sm font-semibold text-muted">about</span>}
                  {formatRand(line.priceCents)}
                </>
              )}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <MarkChip
          label="bought"
          name={`Bought ${line.name}`}
          checked={shown.ticked}
          onChange={(ticked) => saveMark({ ticked })}
        />
        <MarkChip
          label="already have"
          name={`Already have ${line.name}`}
          checked={shown.alreadyHave}
          onChange={(alreadyHave) => saveMark({ alreadyHave })}
        />
        {queuedMark && <WaitingToSync />}
      </div>
      {markError && (
        <p role="alert" className={errorText}>
          {markError}
        </p>
      )}

      {open === 'picker' && (
        <div className="pt-2">
          <ProductPicker
            ingredientId={line.ingredientId}
            ingredientName={line.name}
            linked={line.products}
            found={picker.found}
            searching={picker.searching}
            now={at}
            onDone={close}
          />
        </div>
      )}
      {open === 'price' && (
        <div className={`${panelBox} mt-2`}>
          {priceProducts.map((p) => (
            <PriceForm key={p.id} product={p} onDone={close} />
          ))}
          <button type="button" onClick={close} className={`${quietButton} -ml-4 self-start`}>
            Cancel
          </button>
        </div>
      )}
      {open === 'pack' && (
        <div className={`${panelBox} mt-2`}>
          {packProducts.map((p) => (
            <PackForm key={p.id} product={p} onDone={close} />
          ))}
          <OtherPanels onPick={() => toggle('picker')} onClose={close} />
        </div>
      )}
      {open === 'grams' && (
        <div className={`${panelBox} mt-2`}>
          <GramsForm line={line} onDone={close} />
          <OtherPanels onPick={() => toggle('picker')} onClose={close} />
        </div>
      )}
    </li>
  );
}

function OtherPanels({ onPick, onClose }: { onPick: () => void; onClose: () => void }) {
  const online = useOnline();
  return (
    <div className="-ml-4 flex flex-wrap gap-1">
      <button type="button" disabled={!online} onClick={onPick} className={`${quietButton} disabled:opacity-55`}>
        Pick another product
      </button>
      <button type="button" onClick={onClose} className={quietButton}>
        Cancel
      </button>
    </div>
  );
}

/**
 * Ties a cooked ingredient to the raw one the shop sells, with a yield pre-filled by the AI, or
 * marks it bought as is. The suggestion is asked for from the tap that opens the panel.
 */
function RawWeight({ entry, choices }: { entry: NotOnList & { ingredientId: string }; choices: { id: string; name: string }[] }) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [rawId, setRawId] = useState(choices[0]?.id ?? '');
  const [grams, setGrams] = useState('');
  // Once the owner types a yield, a late suggestion never replaces it.
  const typed = useRef(false);
  // Only the suggestion for the raw ingredient chosen last may fill the field.
  const asked = useRef('');
  const [suggesting, startSuggest] = useTransition();
  const [asIs, startAsIs] = useTransition();
  const [asIsError, setAsIsError] = useState<string | null>(null);
  const [state, formAction, pending] = useEntryForm(setRawLinkAction, () => setOpen(false));

  const suggest = (id: string) => {
    if (!online || typed.current) return;
    asked.current = id;
    startSuggest(async () => {
      let suggested: number | null = null;
      try {
        suggested = (await suggestRawYieldAction(entry.ingredientId, id)).grams;
      } catch {
        // No suggestion (a dropped connection, say): the field stays for the owner to fill.
        return;
      }
      if (suggested !== null && !typed.current && asked.current === id) setGrams(String(suggested));
    });
  };
  const toggle = () => {
    setOpen(!open);
    if (!open && rawId) suggest(rawId);
  };
  const boughtAsIs = () =>
    startAsIs(async () => {
      setAsIsError(null);
      const result = await setBoughtAsIsAction(entry.ingredientId, true);
      setAsIsError(result.error ?? null);
    });
  const off = !online || pending || asIs;

  return (
    <>
      <button type="button" onClick={toggle} aria-expanded={open} disabled={!online && !open} className={panelLink}>
        Set raw weight
        <ChevronIcon size={16} className={`transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className={`${panelBox} mt-1`}>
          {choices.length > 0 ? (
            <form action={formAction} noValidate aria-label={`Raw weight of ${entry.text}`} className="flex flex-col gap-3">
              <input type="hidden" name="cookedId" value={entry.ingredientId} />
              <label className={fieldLabel}>
                Bought raw as
                <select
                  name="rawId"
                  value={rawId}
                  disabled={!online}
                  onChange={(e) => {
                    setRawId(e.target.value);
                    suggest(e.target.value);
                  }}
                  className={input}
                >
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={fieldLabel}>
                Raw grams per 100 g cooked
                <input
                  name="grams"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="10"
                  max="300"
                  value={grams}
                  onChange={(e) => {
                    typed.current = true;
                    setGrams(e.target.value);
                  }}
                  placeholder={suggesting ? 'Working it out' : undefined}
                  aria-invalid={state.errors.grams ? true : undefined}
                  className={input}
                />
              </label>
              <FieldError message={state.errors.grams ?? formAlert(state.errors, ['grams'])} />
              <button type="submit" disabled={off} className={`${primaryButton} self-start`}>
                {pending ? 'Saving' : 'Save'}
              </button>
            </form>
          ) : (
            <p className={noteText}>No raw ingredient in your meals matches this one.</p>
          )}
          <div className="flex flex-col gap-1">
            <button type="button" disabled={off} onClick={boughtAsIs} className={`${secondaryPair} self-start`}>
              Bought as is
            </button>
            <FieldError message={asIsError} />
          </div>
        </div>
      )}
    </>
  );
}

/** A recipe line the list cannot count: its text, the meal it is from, and Set raw weight for a cooked one. */
export function NotOnListRow({ entry, choices }: { entry: NotOnList; choices: { id: string; name: string }[] }) {
  const cooked = entry.kind === 'set-raw-weight' && entry.ingredientId !== null;
  return (
    <li className="flex flex-col gap-0.5 border-t border-line py-3 first:border-t-0">
      <span className="text-[0.9375rem] leading-5 font-bold">{entry.text}</span>
      <span className="text-xs leading-5 font-semibold text-muted">from {entry.recipeName}</span>
      {cooked && <RawWeight entry={{ ...entry, ingredientId: entry.ingredientId as string }} choices={choices} />}
    </li>
  );
}
