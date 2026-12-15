'use client';

import { darkButton, noteText, pagePad, pageTitle } from '@/components/ui';

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className={`flex flex-1 flex-col items-start gap-3 ${pagePad} pt-16`}>
      <h1 className={pageTitle}>Something went wrong.</h1>
      <p className={noteText}>This screen didn’t load. Try it again, and check your connection if it keeps happening.</p>
      <button type="button" onClick={reset} className={`${darkButton} mt-3`}>
        Try again
      </button>
    </main>
  );
}
