import { afterEach, describe, expect, it } from 'vitest';
import { closeTestDbs, createTestDb } from '@/db/test-db';
import { createAuth } from './auth';

const SETTINGS = {
  ownerEmail: 'owner@example.test',
  googleClientId: 'test-client-id',
  googleClientSecret: 'test-client-secret',
};

const oauthSource = {
  method: 'oauth',
  oauth: { providerId: 'google' },
  action: 'create-user',
} as never;

describe('Google-only owner auth', () => {
  afterEach(closeTestDbs);

  it('wires the owner gate into Better Auth', async () => {
    const db = await createTestDb();
    const gate = createAuth(db, SETTINGS).options.user.validateUserInfo;
    const partner = { user: { email: 'partner@example.test' }, source: oauthSource } as never;
    const owner = { user: { email: 'OWNER@example.test' }, source: oauthSource } as never;
    expect(await gate(partner)).toMatchObject({ error: 'not_allowed' });
    expect(await gate(owner)).toBeUndefined();
  });

  it('sends OAuth errors to the LifeOS sign-in page', async () => {
    const db = await createTestDb();
    expect(createAuth(db, SETTINGS).options.onAPIError?.errorURL).toBe('/sign-in');
  });

  it('password sign-in is gone', async () => {
    const db = await createTestDb();
    const auth = createAuth(db, SETTINGS);
    await expect(
      auth.api.signInEmail({ body: { email: 'owner@example.test', password: 'whatever-123' } }),
    ).rejects.toThrow();
    await expect(
      auth.api.signUpEmail({
        body: { email: 'x@example.test', password: 'some password 12', name: 'X' },
      }),
    ).rejects.toThrow();
  });

  it('Google sign-in asks for the account chooser', async () => {
    const db = await createTestDb();
    const auth = createAuth(db, SETTINGS);
    const res = await auth.api.signInSocial({
      body: { provider: 'google', callbackURL: '/today', errorCallbackURL: '/sign-in' },
    });
    const url = new URL(res.url!);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('client_id')).toBe('test-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/callback/google');
  });

  it('without Google credentials, Google sign-in is refused', async () => {
    const db = await createTestDb();
    const auth = createAuth(db, { ownerEmail: 'owner@example.test' });
    await expect(
      auth.api.signInSocial({
        body: { provider: 'google', callbackURL: '/today', errorCallbackURL: '/sign-in' },
      }),
    ).rejects.toThrow();
  });

  it('sessions still last 30 days', async () => {
    const db = await createTestDb();
    expect(createAuth(db, SETTINGS).options.session).toEqual({
      expiresIn: 2592000,
      updateAge: 86400,
    });
  });
});
