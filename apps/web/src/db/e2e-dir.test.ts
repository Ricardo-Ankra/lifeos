import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertSafeE2eDir } from './e2e-dir';

const root = path.resolve('/work/apps/web');

describe('assertSafeE2eDir', () => {
  it('accepts e2e folders inside .data', () => {
    expect(assertSafeE2eDir('.data/e2e', root)).toBe(path.join(root, '.data', 'e2e'));
    expect(assertSafeE2eDir('.data/e2e-pwa', root)).toBe(path.join(root, '.data', 'e2e-pwa'));
  });

  it('refuses a missing value', () => {
    expect(() => assertSafeE2eDir(undefined, root)).toThrow(/not set/);
    expect(() => assertSafeE2eDir('', root)).toThrow(/not set/);
  });

  it('refuses the real database, .data itself and other names', () => {
    for (const bad of ['.data/pglite', '.data', '.data/', '.data/other', '.data/xe2e']) {
      expect(() => assertSafeE2eDir(bad, root), bad).toThrow(/Refusing/);
    }
  });

  it('refuses anything outside .data, however it is spelled', () => {
    for (const bad of ['.', '..', 'e2e', '.data/../e2e', '../.data/e2e', '/etc/e2e', path.resolve('/elsewhere/.data/e2e')]) {
      expect(() => assertSafeE2eDir(bad, root), bad).toThrow(/Refusing/);
    }
  });

  it('refuses nested folders', () => {
    expect(() => assertSafeE2eDir('.data/e2e/inner', root)).toThrow(/Refusing/);
  });
});
