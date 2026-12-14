import { NOT_ALLOWED } from '@/auth/owner-gate';

export const GENERIC_SIGN_IN_ERROR = "Google sign-in didn't work. Please try again.";

/** Turns the `error` code Better Auth puts on the sign-in URL into words for the owner. */
export function signInErrorMessage(code: string | undefined): string | null {
  if (code === undefined) return null;
  if (code === NOT_ALLOWED) return "That Google account isn't allowed here.";
  return GENERIC_SIGN_IN_ERROR;
}
