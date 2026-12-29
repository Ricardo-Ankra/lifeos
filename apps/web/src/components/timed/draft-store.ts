import type { TimedForm } from './form-state';

// What is typed is kept on the phone until it is saved, so a locked phone or lost signal never costs sixteen splits.

const KEY = 'lifeos-timed-draft';

export type StoredDraft = { id: string; page: string; form: TimedForm };

/** The draft of this page (`page` names its day and plan), or null. */
export function readDraft(page: string, blank: TimedForm): StoredDraft | null {
  try {
    const held = JSON.parse(localStorage.getItem(KEY) ?? 'null') as StoredDraft | null;
    if (!held || held.page !== page || typeof held.id !== 'string' || !Array.isArray(held.form?.rows)) return null;
    // Over a blank form, so a draft from before a box existed still opens.
    return { ...held, form: { ...blank, ...held.form } };
  } catch {
    return null;
  }
}

export function keepDraft(draft: StoredDraft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Full or switched off: the form still works, it is only not kept.
  }
}

export function dropDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}
