import { NextRequest, NextResponse } from 'next/server';

// Pages anyone can open without signing in
const isPublic = (path: string) => path === '/login' || path.startsWith('/share/');

const REFRESH_MARGIN_MS = 60_000;

// Reads exp from the access token without checking the signature: this only decides whether to
// refresh before rendering. The backend verifies the token on every API call.
function expiresAt(token: string | undefined): number | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const here = pathname + search;
  // Server components read this to build /login?next=... when the session cannot be renewed
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-pathname', here);

  const exp = expiresAt(req.cookies.get('access_token')?.value);
  const fresh = exp !== null && exp - Date.now() > REFRESH_MARGIN_MS;
  if (fresh || isPublic(pathname)) return NextResponse.next({ request: { headers: requestHeaders } });

  // Missing or about to expire. The refresh cookie is scoped to /api/auth, so this request does not
  // carry it: bounce through /api/auth/resume, which receives it, refreshes, and comes back here.
  // Without a refresh cookie, resume sends the browser on to /login?next=...
  const resume = new URL('/api/auth/resume', req.url);
  resume.searchParams.set('next', here);
  return NextResponse.redirect(resume);
}

export const config = {
  // Pages only: not the API proxy, Next.js assets, or files with an extension
  matcher: ['/((?!api/|_next/|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)'],
};
