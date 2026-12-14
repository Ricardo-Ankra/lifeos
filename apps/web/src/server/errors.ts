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
