export type EntryState = {
  errors: Record<string, string>;
  /** What the owner typed when the save failed, so the form is not wiped. */
  values: Record<string, string> | null;
  /** Counts successful saves; a change tells the form to reset itself. */
  saved: number;
};

export const initialEntryState: EntryState = { errors: {}, values: null, saved: 0 };

export type CarryState = { message: string | null; error: string | null };
