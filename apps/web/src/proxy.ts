import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';
import { isPublicPath } from '@/auth/public-paths';

// Cheap presence check only. Real session validation happens in requireOwner().
export function proxy(request: NextRequest) {
  if (isPublicPath(request.nextUrl.pathname) || getSessionCookie(request)) {
    return NextResponse.next();
  }
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

// Broad on purpose: isPublicPath decides, so the tested code is the code that runs.
export const config = {
  matcher: '/:path*',
};
