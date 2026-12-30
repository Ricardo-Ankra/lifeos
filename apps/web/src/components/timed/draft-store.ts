import type { Day } from '@/domain/dates';
import { isDay, type TimedForm } from './form-state';

// What is typed is kept on the phone until it is saved, so a locked phone or lost signal never costs sixteen splits.

const keyOf = (page: string) => `lifeos-timed-draft:${page}`;

export type StoredDraft = { id: string; form: TimedForm };

/** Names the page a draft is typed on. A plan's is its own whatever day it is by now. */
export const draftPage = ({ pastDay, planId }: { pastDay: Day | null; planId: string | null }) =>
  planId ? `plan:${planId}` : `day:${pastDay ?? ''}`;

/** The draft of a page, or null. */
export function readDraft(page: string, blank: TimedForm): StoredDraft | null {
  try {
    const held = JSON.parse(localStorage.getItem(keyOf(page)) ?? 'null') as StoredDraft | null;
    if (!held || typeof held.id !== 'string' || !Array.isArray(held.form?.rows)) return null;
    // Over a blank form, so a draft from before a box existed still opens.
    const form = { ...blank, ...held.form };
    return { id: held.id, form: isDay(form.day) ? form : { ...form, day: blank.day } };
  } catch {
    return null;
  }
}

export function keepDraft(page: string, draft: StoredDraft): void {
  try {
    localStorage.setItem(keyOf(page), JSON.stringify(draft));
  } catch {
    // Full or switched off: the form still works, it is only not kept.
  }
}

export function dropDraft(page: string): void {
  try {
    localStorage.removeItem(keyOf(page));
  } catch {
    // Nothing was kept.
  }
}
