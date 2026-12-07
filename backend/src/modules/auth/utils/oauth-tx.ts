import { timingSafeEqual } from 'crypto';

// What the signed oauth_tx cookie carries between /auth/google and its callback
export interface OAuthTx {
  state: string;
  verifier: string;
  next: string;
}

// The callback's query string: Google adds parameters of its own (scope, authuser, hd, prompt, iss...),
// so it is parsed here rather than by a DTO, which the global forbidNonWhitelisted pipe would reject.
export type CallbackQuery = Record<string, unknown>;

export type ParsedCallback = { ok: true; code: string; verifier: string; next: string } | { ok: false; error: 'state' | 'google' };

export const isOAuthTx = (v: unknown): v is OAuthTx =>
  typeof v === 'object' &&
  v !== null &&
  'state' in v &&
  typeof v.state === 'string' &&
  'verifier' in v &&
  typeof v.verifier === 'string' &&
  'next' in v &&
  typeof v.next === 'string';

export const timingSafeEqualStr = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// The state is checked first, so a forged callback learns nothing about Google's answer.
// A tampered signed cookie comes back as false, a missing one as undefined: both fail isOAuthTx.
export function parseCallback(tx: unknown, query: CallbackQuery): ParsedCallback {
  if (!isOAuthTx(tx) || typeof query.state !== 'string' || !timingSafeEqualStr(tx.state, query.state)) {
    return { ok: false, error: 'state' };
  }
  if (query.error || typeof query.code !== 'string' || !query.code) return { ok: false, error: 'google' };
  return { ok: true, code: query.code, verifier: tx.verifier, next: tx.next };
}
