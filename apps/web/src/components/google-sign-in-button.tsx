'use client';

import { useEffect, useState } from 'react';
import { authClient } from '@/auth/auth-client';
import { GENERIC_SIGN_IN_ERROR } from '@/app/sign-in/messages';

export function GoogleSignInButton() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  // Coming back with the browser's back button can restore the page frozen mid-click.
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) setPending(false);
    }
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  async function onClick() {
    setPending(true);
    setFailed(false);
    try {
      // On success the client sends the browser to Google, so the page unloads.
      const { error } = await authClient.signIn.social({
        provider: 'google',
        callbackURL: '/today',
        errorCallbackURL: '/sign-in',
      });
      if (error) throw new Error(error.message);
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      {failed && (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
          {GENERIC_SIGN_IN_ERROR}
        </p>
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="inline-flex min-h-14 w-full items-center justify-center gap-3 rounded-full bg-panel px-6 text-base font-bold text-ink shadow-[0_1px_2px_rgba(11,27,43,0.08),0_4px_16px_rgba(11,27,43,0.06)] ring-1 ring-line transition-transform active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
      >
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        Continue with Google
      </button>
    </>
  );
}
