import { describe, expect, it } from 'vitest';
import { settingsBack, settingsHref } from './nav-links';

describe('settingsHref', () => {
  it('carries the tab it was opened from', () => {
    expect(settingsHref('week')).toBe('/settings?from=week');
  });
});

describe('settingsBack', () => {
  it('returns to the tab Settings was opened from', () => {
    expect(settingsBack('week')).toEqual({ href: '/week', label: 'Back to Week' });
    expect(settingsBack('meals')).toEqual({ href: '/meals', label: 'Back to Meals' });
    expect(settingsBack('progress')).toEqual({ href: '/progress', label: 'Back to Progress' });
  });

  it('falls back to Today for a missing, unknown or repeated from', () => {
    expect(settingsBack(undefined)).toEqual({ href: '/today', label: 'Back to Today' });
    expect(settingsBack('nonsense')).toEqual({ href: '/today', label: 'Back to Today' });
    expect(settingsBack('settings')).toEqual({ href: '/today', label: 'Back to Today' });
    expect(settingsBack(['week', 'shop'])).toEqual({ href: '/today', label: 'Back to Today' });
  });
});
