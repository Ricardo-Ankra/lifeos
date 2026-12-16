import Link from 'next/link';
import { BagIcon, BowlIcon, CalendarIcon, ChartIcon, HomeIcon } from './icons';

export type TabId = 'today' | 'week' | 'shop' | 'meals' | 'progress';

const TABS: { id: TabId; href: string; label: string; Icon: typeof HomeIcon }[] = [
  { id: 'today', href: '/today', label: 'Today', Icon: HomeIcon },
  { id: 'week', href: '/week', label: 'Week', Icon: CalendarIcon },
  { id: 'shop', href: '/shop', label: 'Shop', Icon: BagIcon },
  { id: 'meals', href: '/meals', label: 'Meals', Icon: BowlIcon },
  { id: 'progress', href: '/progress', label: 'Progress', Icon: ChartIcon },
];

export function BottomTabs({ active }: { active: TabId }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-md justify-around px-4">
        {TABS.map(({ id, href, label, Icon }) => {
          const current = id === active;
          return (
            <li key={id} className="flex-1">
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={`relative flex min-h-16 flex-col items-center justify-center gap-1 text-xs ${
                  current ? 'font-bold text-ink' : 'font-semibold text-muted hover:text-ink'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-0 h-[3px] w-6 rounded-b-full ${current ? 'bg-ink' : 'bg-transparent'}`}
                />
                <Icon size={24} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
