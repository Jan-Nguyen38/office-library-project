import { isOAuthTx, parseCallback, timingSafeEqualStr } from './oauth-tx';

describe('oauth-tx', () => {
  const tx = { state: 'st', verifier: 've', next: '/docs' };

  it('isOAuthTx accepts only the full shape', () => {
    expect(isOAuthTx(tx)).toBe(true);
    for (const v of [undefined, false, null, 'x', { state: 'a', verifier: 'b' }, { ...tx, next: 1 }]) {
      expect(isOAuthTx(v)).toBe(false);
    }
  });

  it('timingSafeEqualStr compares whole strings', () => {
    expect(timingSafeEqualStr('abc', 'abc')).toBe(true);
    expect(timingSafeEqualStr('abc', 'abd')).toBe(false);
    expect(timingSafeEqualStr('abc', 'ab')).toBe(false);
  });

  it('returns code, verifier and next for a valid callback, ignoring extra Google params', () => {
    expect(parseCallback(tx, { state: 'st', code: 'c0de', scope: 'openid', authuser: '0', hd: 'acme.test' })).toEqual({
      ok: true,
      code: 'c0de',
      verifier: 've',
      next: '/docs',
    });
  });

  it("fails with 'state' for a missing/tampered cookie or a state mismatch, before looking at Google's answer", () => {
    expect(parseCallback(undefined, { state: 'st', code: 'c' })).toEqual({ ok: false, error: 'state' });
    expect(parseCallback(false, { state: 'st', code: 'c' })).toEqual({ ok: false, error: 'state' });
    expect(parseCallback(tx, { state: 'other', error: 'access_denied' })).toEqual({ ok: false, error: 'state' });
    expect(parseCallback(tx, { state: ['st'], code: 'c' })).toEqual({ ok: false, error: 'state' });
  });

  it("fails with 'google' when Google reports an error or sends no code", () => {
    expect(parseCallback(tx, { state: 'st', error: 'access_denied' })).toEqual({ ok: false, error: 'google' });
    expect(parseCallback(tx, { state: 'st' })).toEqual({ ok: false, error: 'google' });
    expect(parseCallback(tx, { state: 'st', code: '' })).toEqual({ ok: false, error: 'google' });
    expect(parseCallback(tx, { state: 'st', code: ['a', 'b'] })).toEqual({ ok: false, error: 'google' });
  });
});
