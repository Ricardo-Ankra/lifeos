export const TRY_AGAIN = "Couldn't do that right now. Try again in a moment.";

/** A failed call (network, server) becomes an outcome, so typed text is never lost to an error page. */
export async function attempt<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await call();
  } catch {
    return fallback;
  }
}
