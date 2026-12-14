export { REFRESH_TTL_MS } from '../users/users.constants';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
export const OAUTH_TX_COOKIE = 'oauth_tx';

export const ACCESS_TTL_SEC = 15 * 60;
export const OAUTH_TX_TTL_MS = 10 * 60 * 1000;

// Paths are the ones the browser sees: the frontend proxies /api/* to this backend
export const ACCESS_PATH = '/';
export const REFRESH_PATH = '/api/auth';
export const OAUTH_TX_PATH = '/api/auth/google';

export const PROVIDER_GOOGLE = 'google';
export const JWT_ALGORITHM = 'HS256';

// /auth/google and its callback, per IP and route
export const LOGIN_LIMIT_PER_MIN = 20;
// /auth/refresh, per refresh token (or per IP for requests without one)
export const REFRESH_LIMIT_PER_TOKEN_PER_MIN = 30;
// /auth/refresh, per IP whatever the token: caps floods of random tokens. Generous because a whole
// office shares one NAT address (normal use is about one refresh per user every 15 minutes).
export const REFRESH_LIMIT_PER_IP_PER_MIN = 300;

export const TOO_MANY_REQUESTS_MESSAGE = 'Too many requests, please try again later';
export const SESSION_EXPIRED_MESSAGE = 'Session expired, please sign in again';

// Outcomes of completeLogin that end in a redirect to /login?error=<code>
export type LoginError = 'domain' | 'disabled' | 'conflict';
// Every code the callback can send the browser: bad OAuth transaction, Google failure, unexpected error
export type CallbackError = LoginError | 'state' | 'google' | 'server';
