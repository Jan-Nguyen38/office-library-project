import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL } from '@/utils/api.server';
import { loginPath, safeNext } from '@/utils/safe-next';

export const dynamic = 'force-dynamic';

// Filesystem routes win over the /api/:path* rewrite, so this handler runs in Next.js.
// It sits under /api/auth, the path of the refresh cookie, so the browser sends that cookie here.
// middleware.ts redirects page requests here when the access token is missing or nearly expired.
export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get('next'));
  const toLogin = NextResponse.redirect(new URL(loginPath(next), req.url), 303);
  toLogin.headers.set('Cache-Control', 'no-store');

  const refreshToken = req.cookies.get('refresh_token')?.value;
  if (!refreshToken) return toLogin;

  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/auth/refresh`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        cookie: `refresh_token=${refreshToken}`,
        // The backend's CSRF check expects our own origin on POST
        origin: process.env.FRONTEND_URL ?? req.nextUrl.origin,
        'user-agent': req.headers.get('user-agent') ?? '',
        'x-forwarded-for': req.ip ?? req.headers.get('x-forwarded-for') ?? '',
      },
    });
  } catch {
    return toLogin;
  }

  const out = res.ok ? NextResponse.redirect(new URL(next, req.url), 303) : toLogin;
  out.headers.set('Cache-Control', 'no-store');
  // New cookies on success, cleared cookies on failure
  for (const cookie of res.headers.getSetCookie()) out.headers.append('set-cookie', cookie);
  return out;
}
