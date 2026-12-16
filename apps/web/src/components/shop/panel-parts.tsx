'use client';

import { useActionState } from 'react';
import { initialEntryState, type EntryState } from '../entry-state';
import { errorText } from '../ui';

/** The box an opened line panel sits in, as on the Week tab. */
export const panelBox = 'flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line';

/** A line's problem, or another way into a panel, drawn as a tappable link with a chevron. */
export const panelLink =
  '-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-full px-2 text-sm font-bold text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55';

type FormAction = (previous: EntryState, form: FormData) => Promise<EntryState>;

/** A form's state; `onDone` runs after a save that worked. */
export function useEntryForm(action: FormAction, onDone?: () => void) {
  return useActionState(async (previous: EntryState, form: FormData) => {
    const next = await action(previous, form);
    if (next.saved > previous.saved) onDone?.();
    return next;
  }, initialEntryState);
}

export function FieldError({ message }: { message: string | undefined | null }) {
  if (!message) return null;
  return (
    <span role="alert" className={errorText}>
      {message}
    </span>
  );
}
