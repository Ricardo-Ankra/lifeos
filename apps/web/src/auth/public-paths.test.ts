import { describe, expect, it } from 'vitest';
import { isPublicPath } from './public-paths';

describe('isPublicPath', () => {
  it.each([
    '/sign-in',
    '/api/auth/sign-in/social',
    '/api/auth/callback/google',
    '/icons/a.png',
    '/offline',
    '/manifest.webmanifest',
    '/sw.js',
    '/_next/static/x.js',
  ])('lets %s through', (p) => expect(isPublicPath(p)).toBe(true));

  it.each(['/today', '/', '/offline-x', '/api/authz', '/sign-in-x', '/iconsx', '/sw.js.map', '/api/auth-export'])(
    'gates %s',
    (p) => expect(isPublicPath(p)).toBe(false),
  );
});
