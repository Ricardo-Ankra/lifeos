import { revalidatePath } from 'next/cache';
import { initialEntryState, type EntryState, type LoggedEntry } from '@/components/entry-state';
import { numberOrNull, typedNumber } from '@/domain/typed-number';
import { NotFoundError, ValidationError } from '@/server/errors';

/** Plain helpers shared by the Today and Progress server actions (not a 'use server' file). */
export function readValues(form: FormData, names: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of names) {
    const raw = form.get(name);
    values[name] = typeof raw === 'string' ? raw.trim() : '';
  }
  return values;
}

/** A required number, comma or point for the decimal: blank becomes NaN so validation reports it under the field. */
export function required(raw: string): number {
  return typedNumber(raw);
}

/** An optional number: blank means not given. */
export function optional(raw: string): number | undefined {
  return raw === '' ? undefined : typedNumber(raw);
}

/** A number, null for an empty box, or undefined when the form had no such box (a page from before it existed). */
export function boxed(form: FormData, name: string): number | null | undefined {
  const raw = form.get(name);
  return typeof raw === 'string' ? numberOrNull(raw) : undefined;
}

export function revalidateScreens(): void {
  revalidatePath('/today');
  revalidatePath('/progress', 'layout');
  revalidatePath('/gym', 'layout');
  revalidatePath('/meals', 'layout');
  revalidatePath('/week');
  revalidatePath('/shop');
  revalidatePath('/eat-out');
  revalidatePath('/goal');
  revalidatePath('/settings');
}

export function succeeded(previous: EntryState, logged?: LoggedEntry): EntryState {
  return { ...initialEntryState, saved: previous.saved + 1, ...(logged ? { logged } : {}) };
}

/**
 * Turns a ValidationError into form state, and an entry that vanished (deleted elsewhere)
 * into a form-level message; anything else is rethrown.
 */
export function failed(previous: EntryState, err: unknown, values: Record<string, string>): EntryState {
  if (err instanceof ValidationError) return { errors: err.fields, values, saved: previous.saved };
  if (err instanceof NotFoundError) {
    return { errors: { form: 'That entry no longer exists.' }, values, saved: previous.saved };
  }
  throw err;
}
