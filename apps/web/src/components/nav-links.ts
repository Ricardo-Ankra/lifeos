export type TabId = 'today' | 'week' | 'shop' | 'meals' | 'progress';

/** The bottom tabs, in order. The one place their names and addresses live. */
export const TABS: { id: TabId; href: string; label: string }[] = [
  { id: 'today', href: '/today', label: 'Today' },
  { id: 'week', href: '/week', label: 'Week' },
  { id: 'shop', href: '/shop', label: 'Shop' },
  { id: 'meals', href: '/meals', label: 'Meals' },
  { id: 'progress', href: '/progress', label: 'Progress' },
];

/** The tab a page address names, or undefined for anything else. */
export function knownTab(name: string | string[] | undefined) {
  return typeof name === 'string' ? TABS.find((t) => t.id === name) : undefined;
}

/** Where the gear on a tab leads: Settings, remembering the tab to come back to. */
export function settingsHref(from: TabId): string {
  return `/settings?from=${from}`;
}

/** Settings' Back link. Anything but one known tab name goes to Today. */
export function settingsBack(from: string | string[] | undefined): { href: string; label: string } {
  const target = knownTab(from) ?? TABS[0];
  return { href: target.href, label: `Back to ${target.label}` };
}

/** The Goal screen, remembering where it was opened and, from Settings, the tab behind that. */
export function goalHref(from: 'progress' | 'settings', tab?: TabId): string {
  return `/goal?from=${from}${tab ? `&tab=${tab}` : ''}`;
}

/** The Goal screen's Back link: Settings with its tab, or else Progress. */
export function goalBack(
  from: string | string[] | undefined,
  tab: string | string[] | undefined,
): { href: string; label: string } {
  if (from !== 'settings') return { href: '/progress', label: 'Back to Progress' };
  const known = knownTab(tab);
  return { href: known ? settingsHref(known.id) : '/settings', label: 'Back to Settings' };
}
