const PUBLIC_EXACT = new Set(['/sign-in', '/offline', '/manifest.webmanifest', '/sw.js', '/favicon.ico']);
const PUBLIC_PREFIXES = ['/api/auth/', '/icons/', '/_next/'];

/** Paths reachable without a session. Exact match or a real directory boundary, never a bare prefix. */
export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (pathname === '/api/auth') return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
