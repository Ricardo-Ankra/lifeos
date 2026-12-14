import Link from 'next/link';
import { BottomTabs } from '@/components/bottom-tabs';

// Placeholder until the Today screen is built.
export default function TodayPage() {
  return (
    <>
      <main className="flex flex-1 flex-col gap-4 p-4">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Today</h1>
          <Link
            href="/settings"
            aria-label="Settings"
            className="flex min-h-11 min-w-11 items-center justify-center rounded"
          >
            <span aria-hidden="true" className="text-2xl">&#9881;</span>
          </Link>
        </header>
      </main>
      <BottomTabs active="today" />
    </>
  );
}
