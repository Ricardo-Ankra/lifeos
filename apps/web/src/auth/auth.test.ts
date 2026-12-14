import { afterEach, describe, expect, it } from 'vitest';
import { closeTestDbs, createTestDb } from '@/db/test-db';
import { createAuth } from './auth';
import { createOwner } from './create-owner';

describe('single-owner auth', () => {
  afterEach(closeTestDbs);

  it('creates the owner, who can then sign in', async () => {
    const db = await createTestDb();
    const auth = createAuth(db);
    await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
    const res = await auth.api.signInEmail({
      body: { email: 'owner@example.test', password: 'correct horse battery' },
    });
    expect(res.user.email).toBe('owner@example.test');
  });

  it('refuses a second account', async () => {
    const db = await createTestDb();
    await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
    await expect(
      createOwner(db, 'other@example.test', 'another password 1', 'Other'),
    ).rejects.toThrow(/already exists/);
  });

  it('rejects public sign-up', async () => {
    const db = await createTestDb();
    const auth = createAuth(db);
    await expect(
      auth.api.signUpEmail({
        body: { email: 'x@example.test', password: 'some password 12', name: 'X' },
      }),
    ).rejects.toThrow();
  });

  it('rejects a wrong password', async () => {
    const db = await createTestDb();
    const auth = createAuth(db);
    await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
    await expect(
      auth.api.signInEmail({ body: { email: 'owner@example.test', password: 'wrong' } }),
    ).rejects.toThrow();
  });

  it('rejects a short password', async () => {
    const db = await createTestDb();
    await expect(createOwner(db, 'owner@example.test', 'short', 'Owner')).rejects.toThrow(
      'Password must be at least 8 characters.',
    );
  });
});
