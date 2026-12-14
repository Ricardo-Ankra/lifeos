import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkOwner } from './owner-gate';

const OWNER = 'owner@example.test';

describe('checkOwner', () => {
  beforeEach(() => {
    // The not_configured branch logs once per refused attempt; keep test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('allows the owner', () =>
    expect(checkOwner({ email: OWNER, emailVerified: true }, OWNER)).toBeUndefined());

  it('ignores case and spaces on both sides', () =>
    expect(checkOwner({ email: ' Owner@Example.TEST ' }, '  OWNER@example.test ')).toBeUndefined());

  it('refuses another address', () =>
    expect(checkOwner({ email: 'partner@example.test', emailVerified: true }, OWNER)).toEqual({
      error: 'not_allowed',
      errorDescription: "That Google account isn't allowed here.",
    }));

  it.each([undefined, '', '   '])('refuses everyone when OWNER_EMAIL is %j', (owner) => {
    expect(checkOwner({ email: OWNER }, owner)?.error).toBe('not_configured');
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, null, ''])('refuses a missing email (%j)', (email) =>
    expect(checkOwner({ email }, OWNER)?.error).toBe('not_allowed'));

  it('refuses an unverified Google address', () =>
    expect(checkOwner({ email: OWNER, emailVerified: false }, OWNER)?.error).toBe('not_allowed'));
});
