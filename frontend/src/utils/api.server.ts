import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError } from './api';
import { loginPath } from './safe-next';

// Server components call the backend directly (no proxy hop) and forward the browser's cookies
export const BACKEND_URL = process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:8080';

interface Options {
  // false: return null instead of redirecting to /login when there is no valid session
  redirectOn401?: boolean;
}

export async function serverRequest<T>(path: string, init: RequestInit = {}, opts: Options = {}): Promise<T> {
  const cookie = cookies().toString();
  const res = await fetch(`${BACKEND_URL}${path}`, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...init.headers },
  });
  const body = await res.json().catch(() => null);
  if (res.status === 401) {
    if (opts.redirectOn401 === false) return null as T;
    // middleware.ts refreshes before rendering, so this is a session that cannot be renewed
    redirect(loginPath(headers().get('x-pathname') ?? '/'));
  }
  if (!res.ok) throw new ApiError(body?.message ?? 'Lỗi gọi API', res.status);
  return body?.data as T;
}
