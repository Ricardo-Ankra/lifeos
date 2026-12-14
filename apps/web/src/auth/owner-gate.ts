export const NOT_ALLOWED = 'not_allowed';
export const NOT_CONFIGURED = 'not_configured';

type Refusal = { error: string; errorDescription?: string };

const normalise = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

/**
 * Decides whether a Google identity may sign in. Returns undefined when allowed,
 * otherwise the refusal Better Auth hands back to the sign-in page as `?error=<code>`.
 */
export function checkOwner(
  identity: { email?: string | null; emailVerified?: boolean | null },
  ownerEmail: string | undefined,
): Refusal | undefined {
  const owner = normalise(ownerEmail);
  if (!owner) {
    console.error('LifeOS sign-in: OWNER_EMAIL is not set, so every sign-in is refused.');
    return { error: NOT_CONFIGURED };
  }
  const email = normalise(identity.email);
  if (!email || email !== owner || identity.emailVerified === false) {
    return { error: NOT_ALLOWED, errorDescription: "That Google account isn't allowed here." };
  }
  return undefined;
}
