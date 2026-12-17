'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition, type FormEvent } from 'react';
import { acceptMenuAction, findMenuAction, type LookupAnswer } from '@/app/(app)/eat-out/actions';
import type { MenuDraft } from '@/server/eat-out/menus';
import { errorText, fieldLabel, input, noteText, primaryButton, primaryPair, secondaryPair } from '../ui';
import { useOnline } from '../use-online';

const LOOKING_UP = 'Looking up the menu. This takes about 15 seconds.';
const DOWN = "Couldn't look that up right now. Try again in a moment.";

export function noMenuText(name: string): string {
  return `Couldn't find a menu for ${name}. Check the name or add the area.`;
}

/** A call that fails on the way (network, server) becomes an answer, so what was typed is never lost. */
export async function askSafely(call: () => Promise<LookupAnswer>): Promise<LookupAnswer> {
  try {
    return await call();
  } catch {
    return { status: 'error', error: DOWN };
  }
}

export function LookingUp() {
  return (
    <p role="status" className={noteText}>
      {LOOKING_UP}
    </p>
  );
}

/** Asked before a menu found under another name is saved. No needs no connection. */
export function DidYouMean({
  name,
  onYes,
  onNo,
  pending,
  online,
}: {
  name: string;
  onYes: () => void;
  onNo: () => void;
  pending: boolean;
  online: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl p-4 ring-[1.5px] ring-line">
      <p className="text-[0.9375rem] leading-5 font-bold">{`Did you mean ${name}?`}</p>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" disabled={pending || !online} onClick={onYes} className={primaryPair}>
          Yes
        </button>
        <button type="button" disabled={pending} onClick={onNo} className={secondaryPair}>
          No
        </button>
      </div>
    </div>
  );
}

/** The restaurant field: opens a saved menu, or looks one up and asks about a different name first. */
export function FindRestaurant({ initialText }: { initialText: string }) {
  const router = useRouter();
  const online = useOnline();
  const fieldId = useId();
  const errorId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<MenuDraft | null>(null);
  const [pending, start] = useTransition();

  const answer = (result: LookupAnswer) => {
    if (result.status === 'error') {
      setError(result.error);
      return;
    }
    setError(null);
    if (result.status === 'confirm') {
      setDraft(result.draft);
      return;
    }
    setDraft(null);
    router.push(
      result.status === 'ready'
        ? `/eat-out?r=${encodeURIComponent(result.restaurantId)}`
        : `/eat-out?${new URLSearchParams({ name: result.name })}`,
    );
  };

  const find = (e: FormEvent) => {
    e.preventDefault();
    setDraft(null);
    start(async () => answer(await askSafely(() => findMenuAction(text))));
  };

  const yes = (asked: MenuDraft) => start(async () => answer(await askSafely(() => acceptMenuAction(asked, null))));

  const no = () => {
    setDraft(null);
    field.current?.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <form aria-label="Find a restaurant" onSubmit={find} noValidate className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className={fieldLabel}>
          Restaurant, and area if it helps
        </label>
        <div className="flex gap-2">
          <input
            id={fieldId}
            ref={field}
            name="restaurant"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            enterKeyHint="search"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={`${input} min-w-0 flex-1`}
          />
          <button type="submit" disabled={pending || !online} className={`${primaryButton} shrink-0`}>
            Find
          </button>
        </div>
        {error && (
          <p id={errorId} role="alert" className={errorText}>
            {error}
          </p>
        )}
      </form>
      {pending && <LookingUp />}
      {draft && <DidYouMean name={draft.foundName} onYes={() => yes(draft)} onNo={no} pending={pending} online={online} />}
    </div>
  );
}
