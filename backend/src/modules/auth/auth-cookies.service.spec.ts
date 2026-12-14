import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { AuthCookiesService } from './auth-cookies.service';

type Call = { op: 'set' | 'clear'; name: string; value?: unknown; options: CookieOptions };

const fakeResponse = () => {
  const calls: Call[] = [];
  const res = {
    cookie: (name: string, value: unknown, options: CookieOptions) => {
      calls.push({ op: 'set', name, value, options });
      return res;
    },
    clearCookie: (name: string, options: CookieOptions) => {
      calls.push({ op: 'clear', name, options });
      return res;
    },
  };
  return { res: res as unknown as Response, calls };
};

const cookiesFor = (nodeEnv: string) =>
  new AuthCookiesService({ get: (key: string) => (key === 'NODE_ENV' ? nodeEnv : undefined) } as unknown as ConfigService);

describe('AuthCookiesService', () => {
  it('sets httpOnly, SameSite=Lax session cookies on their paths with their lifetimes', () => {
    const { res, calls } = fakeResponse();
    cookiesFor('test').setSession(res, 'acc', 'ref');
    expect(calls).toEqual([
      { op: 'set', name: 'access_token', value: 'acc', options: { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 15 * 60 * 1000 } },
      {
        op: 'set',
        name: 'refresh_token',
        value: 'ref',
        options: { httpOnly: true, sameSite: 'lax', secure: false, path: '/api/auth', maxAge: 7 * 24 * 60 * 60 * 1000 },
      },
    ]);
  });

  it('marks cookies Secure in production', () => {
    const { res, calls } = fakeResponse();
    const cookies = cookiesFor('production');
    cookies.setSession(res, 'acc', 'ref');
    cookies.clearSession(res);
    cookies.setOAuthTx(res, { state: 's', verifier: 'v', next: '/' });
    expect(calls.every((c) => c.options.secure === true)).toBe(true);
  });

  it('clears session cookies on the same paths', () => {
    const { res, calls } = fakeResponse();
    cookiesFor('test').clearSession(res);
    expect(calls.map((c) => [c.op, c.name, c.options.path])).toEqual([
      ['clear', 'access_token', '/'],
      ['clear', 'refresh_token', '/api/auth'],
    ]);
  });

  it('stores the OAuth transaction in a signed cookie for 10 minutes and clears it', () => {
    const { res, calls } = fakeResponse();
    const cookies = cookiesFor('test');
    const tx = { state: 's', verifier: 'v', next: '/' };
    cookies.setOAuthTx(res, tx);
    cookies.clearOAuthTx(res);
    expect(calls[0]).toEqual({
      op: 'set',
      name: 'oauth_tx',
      value: tx,
      options: { httpOnly: true, sameSite: 'lax', secure: false, path: '/api/auth/google', maxAge: 10 * 60 * 1000, signed: true },
    });
    expect(calls[1]).toMatchObject({ op: 'clear', name: 'oauth_tx', options: { path: '/api/auth/google', signed: true } });
  });
});
