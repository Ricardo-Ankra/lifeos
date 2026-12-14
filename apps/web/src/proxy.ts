import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';

// Cheap presence check only. Real session validation happens in requireOwner().
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

export const config = {
  matcher: [
    '/((?!sign-in|api/auth|manifest\\.webmanifest|sw\\.js|icons|offline|_next/static|_next/image|favicon\\.ico).*)',
  ],
};
