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
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col px-6 pt-[max(4rem,18vh)] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="flex flex-col gap-3">
        <span aria-hidden="true" className="grid size-14 place-items-center rounded-2xl bg-ink text-xl font-extrabold text-white">
          L
        </span>
        <h1 className="mt-4 text-[2.5rem] leading-none font-extrabold tracking-[-0.035em]">LifeOS</h1>
        <p className="max-w-[18rem] text-lg leading-7 font-semibold text-muted">
          Your weekly fat-loss forecast and today’s targets.
        </p>
      </div>
      <div className="mt-auto flex flex-col gap-4 pt-12">
        {message && (
          <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
            {message}
          </p>
        )}
        <GoogleSignInButton />
      </div>
    </main>
  );
}
