import { describe, expect, it } from 'vitest';
import { signInErrorMessage } from './messages';

describe('signInErrorMessage', () => {
  it('returns null when there is no error', () => {
    expect(signInErrorMessage(undefined)).toBeNull();
  });

  it('explains a refused Google account', () => {
    expect(signInErrorMessage('not_allowed')).toBe("That Google account isn't allowed here.");
  });

  it.each(['access_denied', 'validation_failed', 'not_configured'])(
    'gives the generic message for %s',
    (code) => {
      expect(signInErrorMessage(code)).toBe("Google sign-in didn't work. Please try again.");
    },
  );
});
