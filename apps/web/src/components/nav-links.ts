export type TabId = 'today' | 'week' | 'shop' | 'meals' | 'progress';

/** The bottom tabs, in order. The one place their names and addresses live. */
export const TABS: { id: TabId; href: string; label: string }[] = [
  { id: 'today', href: '/today', label: 'Today' },
  { id: 'week', href: '/week', label: 'Week' },
  { id: 'shop', href: '/shop', label: 'Shop' },
  { id: 'meals', href: '/meals', label: 'Meals' },
  { id: 'progress', href: '/progress', label: 'Progress' },
];

/** Where the gear on a tab leads: Settings, remembering the tab to come back to. */
export function settingsHref(from: TabId): string {
  return `/settings?from=${from}`;
}

/** Settings' Back link. Anything but one known tab name goes to Today. */
export function settingsBack(from: string | string[] | undefined): { href: string; label: string } {
  const tab = typeof from === 'string' ? TABS.find((t) => t.id === from) : undefined;
  const target = tab ?? TABS[0];
  return { href: target.href, label: `Back to ${target.label}` };
}
