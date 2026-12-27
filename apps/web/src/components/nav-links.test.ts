import { describe, expect, it } from 'vitest';
import { goalBack, goalHref, settingsBack, settingsHref } from './nav-links';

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

describe('goalHref', () => {
  it('carries where it was opened from, and the tab behind Settings', () => {
    expect(goalHref('progress')).toBe('/goal?from=progress');
    expect(goalHref('settings', 'week')).toBe('/goal?from=settings&tab=week');
    expect(goalHref('settings')).toBe('/goal?from=settings');
  });
});

describe('goalBack', () => {
  it('returns to Settings, which keeps its own tab', () => {
    expect(goalBack('settings', 'week')).toEqual({ href: '/settings?from=week', label: 'Back to Settings' });
    expect(goalBack('settings', 'nonsense')).toEqual({ href: '/settings', label: 'Back to Settings' });
    expect(goalBack('settings', undefined)).toEqual({ href: '/settings', label: 'Back to Settings' });
  });

  it('returns to Progress from anywhere else', () => {
    for (const from of ['progress', undefined, 'nonsense', ['settings', 'week']]) {
      expect(goalBack(from, 'week')).toEqual({ href: '/progress', label: 'Back to Progress' });
    }
  });
});
