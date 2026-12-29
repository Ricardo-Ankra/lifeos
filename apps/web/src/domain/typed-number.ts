const PLAIN_NUMBER = /^-?(\d+([.,]\d*)?|[.,]\d+)$/;

/**
 * A number as a person types it into a figure field. A comma works as the decimal point,
 * because a phone set to a comma region (South Africa among them) offers only "," on its
 * decimal keypad. Blank, or anything that is not a plain number, is NaN, so validation
 * reports it under the field.
 */
export function typedNumber(raw: string): number {
  const text = raw.trim();
  return PLAIN_NUMBER.test(text) ? Number(text.replace(',', '.')) : Number.NaN;
}

/** For a box that may stay blank: null when it is, else the number, NaN when it is not a plain one. */
export function numberOrNull(raw: string): number | null {
  return raw.trim() === '' ? null : typedNumber(raw);
}
