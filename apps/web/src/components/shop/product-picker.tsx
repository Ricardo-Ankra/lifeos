'use client';

import { useActionState, useState, useTransition } from 'react';
import {
  findCandidatesAction,
  linkProductAction,
  productFromLinkAction,
  setPreferredAction,
  unlinkProductAction,
  // Renamed so the hooks lint rule does not take a server call for a React hook.
  useProductNutritionAction as labelValuesAction,
  type CandidatesResult,
  type LinkState,
  type ShopResult,
} from '@/app/(app)/shop/actions';
import { formatRand } from '@/domain/shopping';
import type { ProductView } from '@/server/shop/catalogue';
import { initialEntryState } from '../entry-state';
import { dangerButton, errorText, fieldLabel, input, noteText, quietButton, secondaryButton } from '../ui';
import { useOnline } from '../use-online';
import { FieldError, panelBox } from './panel-parts';
import { checkedText, packText } from './shop-text';

const UNAVAILABLE = "Woolworths isn't answering right now. You can type prices instead.";
const SHOWN_AT_FIRST = 10;
const initialLinkState: LinkState = { ...initialEntryState, product: null };

/**
 * The picker's search: `search` runs as the picker opens, from the tap itself, so no effect
 * has to start it. Held by the line, which decides when the picker shows.
 */
export function usePickerSearch(ingredientId: string) {
  const [found, setFound] = useState<CandidatesResult | null>(null);
  const [searching, start] = useTransition();
  const search = () =>
    start(async () => {
      setFound(null);
      const result = await findCandidatesAction(ingredientId);
      setFound(result);
    });
  return { found, searching, search };
}

/** "1 kg · R47.99 · today": pack, price and the day the price was checked. */
function details(p: ProductView, now: Date): string {
  const price = p.priceCents === null ? 'no price' : formatRand(p.priceCents);
  return [packText(p.pack), price, checkedText(p.checkedAt, now) ?? 'today'].filter(Boolean).join(' · ');
}

function Candidate({ product, now, disabled, onPick }: { product: ProductView; now: Date; disabled: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] flex-col justify-center rounded-2xl px-2 py-1.5 text-left hover:bg-ground disabled:cursor-not-allowed disabled:opacity-55"
    >
      <span className="text-sm leading-5 font-bold">{product.name}</span>
      <span className="text-xs leading-5 font-semibold text-muted">{details(product, now)}</span>
    </button>
  );
}

/** Pasting a product link from the browser, for a product the categories did not show. */
function PasteLink({ linkedIds, now, off, onLink }: { linkedIds: Set<string>; now: Date; off: boolean; onLink: (id: string) => void }) {
  const [state, formAction, pending] = useActionState(productFromLinkAction, initialLinkState);
  const offered = state.product && !linkedIds.has(state.product.id) ? state.product : null;
  return (
    <form action={formAction} noValidate aria-label="Paste a Woolworths link" key={state.values?.link ?? 'new'} className="flex flex-col gap-2">
      <label className={fieldLabel}>
        Paste a Woolworths link
        <input
          name="link"
          type="url"
          inputMode="url"
          autoComplete="off"
          defaultValue={state.values?.link ?? ''}
          aria-invalid={state.errors.link ? true : undefined}
          className={input}
        />
      </label>
      <FieldError message={state.errors.link ?? state.errors.form} />
      <button type="submit" disabled={pending || off} className={`${secondaryButton} self-start`}>
        {pending ? 'Finding' : 'Find'}
      </button>
      {offered && <Candidate product={offered} now={now} disabled={off} onPick={() => onLink(offered.id)} />}
    </form>
  );
}

/**
 * The products for one ingredient, opened in place under its line: Woolworths candidates to link,
 * a pasted link, and the linked products with Preferred, Unlink and Use pack label values.
 */
export function ProductPicker({
  ingredientId,
  ingredientName,
  linked,
  found,
  searching,
  now,
  onDone,
}: {
  ingredientId: string;
  ingredientName: string;
  linked: (ProductView & { preferred: boolean })[];
  found: CandidatesResult | null;
  searching: boolean;
  now: Date;
  onDone: () => void;
}) {
  const online = useOnline();
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [changing, start] = useTransition();
  const off = changing || !online;
  const linkedIds = new Set(linked.map((p) => p.id));
  const candidates = (found?.products ?? []).filter((p) => !linkedIds.has(p.id));
  const shown = showAll ? candidates : candidates.slice(0, SHOWN_AT_FIRST);

  const run = (change: () => Promise<ShopResult>, closeAfter = false) =>
    start(async () => {
      setError(null);
      const result = await change();
      setError(result.error ?? null);
      if (!result.error && closeAfter) onDone();
    });
  const link = (productId: string) => run(() => linkProductAction(ingredientId, productId), true);

  return (
    <section aria-label={`Products for ${ingredientName}`} aria-busy={searching || changing} className={panelBox}>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
      {found?.unavailable && (
        <p role="status" className="rounded-2xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral-ink">
          {UNAVAILABLE}
        </p>
      )}

      {linked.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-bold text-muted">Linked</h3>
          <ul>
            {linked.map((p) => (
              <li key={p.id} className="flex flex-col gap-1 border-t border-line py-2 first:border-t-0">
                <span className="text-sm leading-5 font-bold">{p.name}</span>
                <span className="text-xs leading-5 font-semibold text-muted">{details(p, now)}</span>
                <div className="-ml-4 flex flex-wrap items-center">
                  <button
                    type="button"
                    aria-pressed={p.preferred}
                    disabled={p.preferred || off}
                    onClick={() => run(() => setPreferredAction(ingredientId, p.id))}
                    className={`${quietButton} aria-pressed:text-mint-ink disabled:cursor-not-allowed aria-[pressed=false]:disabled:opacity-55`}
                  >
                    Preferred
                  </button>
                  <button type="button" disabled={off} onClick={() => run(() => unlinkProductAction(ingredientId, p.id))} className={`${dangerButton} disabled:opacity-55`}>
                    Unlink
                  </button>
                  {p.hasNutrition && (
                    <button type="button" disabled={off} onClick={() => run(() => labelValuesAction(ingredientId, p.id))} className={`${quietButton} disabled:opacity-55`}>
                      Use pack label values
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-bold text-muted">At Woolworths</h3>
        {searching || !found ? (
          <p role="status" className={noteText}>
            Finding products
          </p>
        ) : found.error ? (
          <p role="alert" className={errorText}>
            {found.error}
          </p>
        ) : candidates.length === 0 ? (
          <p className={noteText}>No products found.</p>
        ) : (
          <ul>
            {shown.map((p) => (
              <li key={p.id}>
                <Candidate product={p} now={now} disabled={off} onPick={() => link(p.id)} />
              </li>
            ))}
          </ul>
        )}
        {!searching && candidates.length > shown.length && (
          <button type="button" onClick={() => setShowAll(true)} className={`${quietButton} -ml-4 self-start`}>
            Show all {candidates.length}
          </button>
        )}
      </div>

      <PasteLink linkedIds={linkedIds} now={now} off={off} onLink={link} />

      <button type="button" onClick={onDone} className={`${quietButton} -ml-4 self-start`}>
        Close
      </button>
    </section>
  );
}
