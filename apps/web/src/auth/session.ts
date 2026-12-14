import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from './auth';

/** Server-side guard: returns the signed-in owner or redirects to /sign-in. */
export async function requireOwner(): Promise<{ userId: string }> {
  // headers() first: it makes the page dynamic, so no database is opened while
  // `next build` analyses routes.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) redirect('/sign-in');
  return { userId: session.user.id };
}
