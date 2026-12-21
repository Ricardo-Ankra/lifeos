import Link from 'next/link';
import { SettingsIcon } from './icons';
import { settingsHref, type TabId } from './nav-links';

/** The gear at the right end of a tab's title row. Settings' Back returns to `from`. */
export function SettingsLink({ from }: { from: TabId }) {
  return (
    <Link
      href={settingsHref(from)}
      aria-label="Settings"
      className="grid size-11 shrink-0 place-items-center rounded-full bg-panel text-ink hover:bg-sunken"
    >
      <SettingsIcon size={22} />
    </Link>
  );
}
