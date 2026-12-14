import path from 'node:path';

/**
 * The e2e database directory is deleted before every run, so it must be one we made:
 * inside `<root>/.data/` and named `e2e...`. Returns the absolute path or throws.
 */
export function assertSafeE2eDir(dir: string | undefined, root: string): string {
  if (!dir) {
    throw new Error('E2E_PGLITE_DIR is not set. Refusing to delete anything.');
  }
  const dataRoot = path.resolve(root, '.data');
  const resolved = path.resolve(root, dir);
  const relative = path.relative(dataRoot, resolved);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  if (!inside || path.dirname(resolved) !== dataRoot || !path.basename(resolved).startsWith('e2e')) {
    throw new Error(
      `Refusing to delete "${resolved}": the e2e database must be a folder directly inside ${dataRoot} whose name starts with "e2e".`,
    );
  }
  return resolved;
}
