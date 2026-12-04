import { ExecutionContext, HttpException } from '@nestjs/common';
import { LoginRateLimitGuard, RefreshRateLimitGuard } from './rate-limit.guard';

interface FakeRequest {
  path: string;
  ip?: string;
  cookies?: Record<string, string>;
}

const ctx = (req: FakeRequest) =>
  ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

const passes = (guard: { canActivate(c: ExecutionContext): boolean }, req: FakeRequest, times: number) => {
  for (let i = 0; i < times; i++) expect(guard.canActivate(ctx(req))).toBe(true);
};

const expect429 = (guard: { canActivate(c: ExecutionContext): boolean }, req: FakeRequest) => {
  try {
    guard.canActivate(ctx(req));
    throw new Error('expected 429');
  } catch (e) {
    expect(e).toBeInstanceOf(HttpException);
    expect((e as HttpException).getStatus()).toBe(429);
    expect((e as HttpException).message).toBe('Too many requests, please try again later');
  }
};

describe('LoginRateLimitGuard', () => {
  it('allows 20 requests per minute per IP and path', () => {
    const guard = new LoginRateLimitGuard();
    const req = { path: '/auth/google', ip: '10.0.0.1' };
    passes(guard, req, 20);
    expect429(guard, req);
    // Another path or another IP has its own budget
    passes(guard, { path: '/auth/google/callback', ip: '10.0.0.1' }, 1);
    passes(guard, { path: '/auth/google', ip: '10.0.0.2' }, 1);
  });
});

describe('RefreshRateLimitGuard', () => {
  it('allows 30 requests per minute per refresh token', () => {
    const guard = new RefreshRateLimitGuard();
    const req = { path: '/auth/refresh', ip: '10.0.0.1', cookies: { refresh_token: 'tok-a' } };
    passes(guard, req, 30);
    expect429(guard, req);
    // Same IP, another token: not affected (a whole office can share one NAT address)
    passes(guard, { ...req, cookies: { refresh_token: 'tok-b' } }, 1);
  });

  it('caps one IP at 300 requests per minute whatever the tokens (flood of random tokens)', () => {
    const guard = new RefreshRateLimitGuard();
    for (let i = 0; i < 300; i++) {
      expect(guard.canActivate(ctx({ path: '/auth/refresh', ip: '10.6.6.6', cookies: { refresh_token: `rand-${i}` } }))).toBe(true);
    }
    expect429(guard, { path: '/auth/refresh', ip: '10.6.6.6', cookies: { refresh_token: 'rand-x' } });
    // Other addresses are unaffected
    passes(guard, { path: '/auth/refresh', ip: '10.0.0.1', cookies: { refresh_token: 'rand-x' } }, 1);
  });

  it('counts requests without a refresh cookie per IP', () => {
    const guard = new RefreshRateLimitGuard();
    const req = { path: '/auth/refresh', ip: '10.0.0.9' };
    passes(guard, req, 30);
    expect429(guard, req);
  });
});
