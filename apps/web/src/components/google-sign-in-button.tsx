'use client';

import { useState } from 'react';
import { authClient } from '@/auth/auth-client';
import { GENERIC_SIGN_IN_ERROR } from '@/app/sign-in/messages';

export function GoogleSignInButton() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onClick() {
    setPending(true);
    setFailed(false);
    // On success the client sends the browser to Google, so the page unloads.
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: '/today',
      errorCallbackURL: '/sign-in',
    });
    if (error) {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      {failed && (
        <p role="alert" className="text-sm text-red-700">
          {GENERIC_SIGN_IN_ERROR}
        </p>
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="rounded bg-neutral-900 px-3 py-2 text-base text-white disabled:opacity-60"
      >
        Continue with Google
      </button>
    </>
  );
}
