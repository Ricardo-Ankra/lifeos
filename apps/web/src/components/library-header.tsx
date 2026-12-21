import Link from 'next/link';
import type { ReactNode } from 'react';
import { SettingsLink } from './settings-link';
import { pageTitle } from './ui';

type Part = 'meals' | 'foods' | 'restaurants';

const PARTS: { id: Part; label: string; href: string }[] = [
  { id: 'meals', label: 'Meals', href: '/meals' },
  { id: 'foods', label: 'My foods', href: '/meals/foods' },
  { id: 'restaurants', label: 'Restaurants', href: '/eat-out' },
];

/** The Meals tab's header: title and gear on top, and the switch between its three screens below. */
export function LibraryHeader({ current, action }: { current: Part; action?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className={pageTitle}>Meals</h1>
        <div className="flex items-center gap-2">
          {action}
          <SettingsLink from="meals" />
        </div>
      </div>
      <nav aria-label="Library" className="flex gap-1 rounded-full bg-sunken p-1">
        {PARTS.map((part) => (
          <Link
            key={part.id}
            href={part.href}
            aria-current={part.id === current ? 'page' : undefined}
            className="grid min-h-11 min-w-0 flex-1 place-items-center rounded-full px-2 text-sm font-semibold text-muted aria-[current=page]:bg-panel aria-[current=page]:font-bold aria-[current=page]:text-ink"
          >
            {part.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
