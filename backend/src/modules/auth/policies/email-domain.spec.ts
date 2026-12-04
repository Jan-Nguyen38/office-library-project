import { isAllowedGoogleAccount } from './email-domain';

describe('isAllowedGoogleAccount', () => {
  const allowed = ['acme.test', 'gmail.com'];

  it('accepts a Workspace account whose hd matches the email domain', () => {
    expect(isAllowedGoogleAccount('a@acme.test', 'acme.test', true, allowed)).toBe(true);
    expect(isAllowedGoogleAccount('A@ACME.TEST', 'ACME.test', true, allowed)).toBe(true);
  });

  it('accepts a consumer Gmail account only without hd and only when listed', () => {
    expect(isAllowedGoogleAccount('a@gmail.com', undefined, true, allowed)).toBe(true);
    expect(isAllowedGoogleAccount('a@gmail.com', 'gmail.com', true, allowed)).toBe(false);
    expect(isAllowedGoogleAccount('a@gmail.com', undefined, true, ['acme.test'])).toBe(false);
  });

  it('rejects unverified emails, unlisted domains and mismatched hd', () => {
    expect(isAllowedGoogleAccount('a@acme.test', 'acme.test', false, allowed)).toBe(false);
    expect(isAllowedGoogleAccount('a@other.test', 'other.test', true, allowed)).toBe(false);
    expect(isAllowedGoogleAccount('a@acme.test', undefined, true, allowed)).toBe(false);
    expect(isAllowedGoogleAccount('a@other.test', 'acme.test', true, allowed)).toBe(false);
    expect(isAllowedGoogleAccount('no-at-sign', undefined, true, allowed)).toBe(false);
  });
});
