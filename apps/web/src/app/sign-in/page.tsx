import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from '@/auth/auth';
import { GoogleSignInButton } from '@/components/google-sign-in-button';
import { signInErrorMessage } from './messages';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  // headers() first: it keeps the page dynamic, so `next build` never opens a database.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (session) redirect('/today');

  const { error } = await searchParams;
  const message = signInErrorMessage(Array.isArray(error) ? error[0] : error);

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">LifeOS</h1>
      <div className="flex flex-col gap-4">
        {message && (
          <p role="alert" className="text-sm text-red-700">
            {message}
          </p>
        )}
        <GoogleSignInButton />
      </div>
    </main>
  );
}
