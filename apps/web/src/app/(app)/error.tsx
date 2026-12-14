'use client';

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-start gap-4 p-4">
      <h1 className="text-2xl font-semibold">Something went wrong.</h1>
      <button type="button" onClick={reset} className="min-h-11 rounded bg-neutral-900 px-5 py-2 text-base text-white">
        Try again
      </button>
    </main>
  );
}
