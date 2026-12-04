import type { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
export const OAUTH_TX_COOKIE = 'oauth_tx';

export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const OAUTH_TX_TTL_MS = 10 * 60 * 1000;

// Paths are the ones the browser sees: the frontend proxies /api/* to this backend
export const ACCESS_PATH = '/';
export const REFRESH_PATH = '/api/auth';
export const OAUTH_TX_PATH = '/api/auth/google';

const base = (): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
});

export function setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie(ACCESS_COOKIE, accessToken, { ...base(), path: ACCESS_PATH, maxAge: ACCESS_TTL_SEC * 1000 });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...base(), path: REFRESH_PATH, maxAge: REFRESH_TTL_MS });
}

export function clearSessionCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...base(), path: ACCESS_PATH });
  res.clearCookie(REFRESH_COOKIE, { ...base(), path: REFRESH_PATH });
}

export interface OAuthTx {
  state: string;
  verifier: string;
  next: string;
}

export function setOAuthTxCookie(res: Response, tx: OAuthTx) {
  res.cookie(OAUTH_TX_COOKIE, tx, { ...base(), path: OAUTH_TX_PATH, maxAge: OAUTH_TX_TTL_MS, signed: true });
}

export function clearOAuthTxCookie(res: Response) {
  res.clearCookie(OAUTH_TX_COOKIE, { ...base(), path: OAUTH_TX_PATH, signed: true });
}
