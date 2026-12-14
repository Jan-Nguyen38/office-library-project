// Browser-side API client. Calls go to /api/* on this origin; Next.js proxies them to the backend,
// so the httpOnly session cookies travel automatically and JavaScript never sees a token.
import { loginPath } from "./safe-next";

const BASE = '/api';

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

// One refresh for every request that hit 401 at the same time (single-flight)
let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin', cache: 'no-store' })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

function goToLogin() {
  if (typeof window === 'undefined') return;
  window.location.assign(loginPath(window.location.pathname + window.location.search));
}

function rawFetch(path: string, init: RequestInit) {
  // Let the browser set multipart/form-data with its boundary for FormData bodies
  const isFormData = init.body instanceof FormData;
  return fetch(`${BASE}${path}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    ...init,
    headers: isFormData ? init.headers : { 'Content-Type': 'application/json', ...init.headers },
  });
}

// fetch with the session handling: on 401, refresh once and retry, else send the user to /login
export async function fetchWithSession(path: string, init: RequestInit = {}): Promise<Response> {
  let res = await rawFetch(path, init);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refreshSession()) res = await rawFetch(path, init);
    if (res.status === 401) {
      goToLogin();
      throw new ApiError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 401);
    }
  }
  return res;
}

export async function sendRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchWithSession(path, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(body?.message ?? 'Lỗi gọi API', res.status);
  return body?.data as T;
}
