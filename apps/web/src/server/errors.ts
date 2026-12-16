import type { ZodError, ZodType } from 'zod';

/** Input failed validation. `fields` maps an input field name to a message for the owner. */
export class ValidationError extends Error {
  fields: Record<string, string>;
  constructor(fields: Record<string, string>) {
    super(`Invalid input: ${Object.keys(fields).join(', ')}`);
    this.name = 'ValidationError';
    this.fields = fields;
  }
}

/** An update or delete matched no row for this user. */
export class NotFoundError extends Error {
  constructor(what = 'Entry') {
    super(`${what} not found.`);
    this.name = 'NotFoundError';
  }
}

/**
 * What a button or form says after an unexpected server error. The offline queue reads this
 * exact message as "try again later", so every action must use this constant, never a copy.
 */
export const SOMETHING_WRONG = 'Something went wrong. Try again.';

/** First message per input field, keyed by the first path segment of each issue. */
export function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'input');
    if (!(key in fields)) fields[key] = issue.message;
  }
  return fields;
}

/** Parses with zod; on failure throws a ValidationError. */
export function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError(zodFields(result.error));
}

/**
 * One line about an unexpected error that never carries the owner's text: the error's name,
 * plus its cause's code when that is a string. Messages are left out, because a database
 * error's message holds the query's parameters, and those hold what the owner typed.
 */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return typeof err;
  const cause: unknown = err.cause;
  const code =
    typeof cause === 'object' && cause !== null && 'code' in cause && typeof cause.code === 'string' ? cause.code : null;
  return code ? `${err.name} (${code})` : err.name;
}

/** Logs an unexpected failure in one line, with no owner text. */
export function logUnexpected(what: string, err: unknown): void {
  console.error(`${what} failed: ${describeError(err)}`);
}

/** A Postgres unique violation (23505), whether drizzle wraps it (code on the cause) or not (code on the error). */
export function isUniqueViolation(err: unknown): boolean {
  const hasCode = (e: unknown): boolean =>
    typeof e === 'object' && e !== null && 'code' in e && (e as { code: unknown }).code === '23505';
  return hasCode(err) || (err instanceof Error && hasCode(err.cause));
}
