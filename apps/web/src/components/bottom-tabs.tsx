import Link from 'next/link';

export type TabId = 'today' | 'progress';

const TABS: { id: TabId; href: string; label: string }[] = [
  { id: 'today', href: '/today', label: 'Today' },
  { id: 'progress', href: '/progress', label: 'Progress' },
];

export function BottomTabs({ active }: { active: TabId }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-neutral-300 bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-md">
        {TABS.map((tab) => (
          <li key={tab.id} className="flex-1">
            <Link
              href={tab.href}
              aria-current={tab.id === active ? 'page' : undefined}
              className={`flex min-h-12 items-center justify-center text-sm ${
                tab.id === active ? 'font-semibold underline underline-offset-4' : 'text-neutral-600'
              }`}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
