'use client';

import { useActionState } from 'react';
import { useOnline } from '@/components/use-online';
import { noteText, panel, primaryButton, sectionTitle } from '@/components/ui';
import { refreshPricesAction } from './actions';
import { initialRefreshState } from './settings-state';

export type RunSummary = {
  kind: 'daily' | 'manual';
  outcome: 'running' | 'ok' | 'blocked' | 'error';
  /** Already formatted in Africa/Johannesburg, e.g. "Wednesday 16 Dec at 06:02". */
  when: string;
  priced: number;
  notFound: number;
  message: string | null;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Prices({ lastOk, last }: { lastOk: string | null; last: RunSummary | null }) {
  const online = useOnline();
  const [state, formAction, pending] = useActionState(refreshPricesAction, initialRefreshState);
  const failed = last !== null && (last.outcome === 'blocked' || last.outcome === 'error');
  return (
    <section aria-labelledby="prices-title" className={`${panel} mb-6 flex flex-col gap-4 p-5`}>
      <h2 id="prices-title" className={sectionTitle}>
        Prices
      </h2>
      <p className="text-base font-semibold text-ink">
        {lastOk ? `Woolworths prices last updated ${lastOk}` : 'Not updated yet'}
      </p>
      {last && (
        <p className={noteText}>
          Last run: {count(last.priced, 'price', 'prices')} updated, {last.notFound} not found.
        </p>
      )}
      {failed && last && (
        <p role="status" className="rounded-2xl bg-coral-soft p-3 text-sm leading-5 font-semibold text-coral-ink">
          {last.outcome === 'blocked' ? 'Woolworths blocked the last run' : 'The last run failed'}, {last.when}.
          {last.message ? ` ${last.message}` : ''}
        </p>
      )}
      <form action={formAction} className="flex flex-col gap-2">
        <button type="submit" disabled={pending || !online} className={primaryButton}>
          {pending ? 'Refreshing' : 'Refresh now'}
        </button>
        {!online && <p className={noteText}>Reconnect to refresh prices.</p>}
        {state.outcome === 'skipped' && <p className={noteText}>A refresh is already running.</p>}
        {state.outcome === 'ok' && (
          <p role="status" className={noteText}>
            Done: {count(state.priced, 'price', 'prices')} updated, {state.notFound} not found.
          </p>
        )}
      </form>
      <p className={noteText}>
        Prices refresh every morning. Refresh now checks for up to a minute, and a later run carries on where it stopped.
      </p>
    </section>
  );
}
