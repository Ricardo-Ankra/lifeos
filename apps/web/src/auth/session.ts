import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from './auth';

/** Server-side guard: returns the signed-in owner or redirects to /sign-in. */
export async function requireOwner(): Promise<{ userId: string }> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect('/sign-in');
  return { userId: session.user.id };
}
