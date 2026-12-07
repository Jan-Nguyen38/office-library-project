import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OriginGuard } from './origin.guard';

describe('OriginGuard', () => {
  const guard = new OriginGuard({ getOrThrow: () => 'http://localhost:3000/some/path' } as unknown as ConfigService);
  const ctx = (method: string, origin?: string) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ method, get: (h: string) => (h === 'origin' ? origin : undefined) }) }),
    }) as unknown as ExecutionContext;

  it('lets safe methods through whatever the Origin', () => {
    for (const m of ['GET', 'HEAD', 'OPTIONS']) expect(guard.canActivate(ctx(m, 'https://evil.example'))).toBe(true);
  });

  it('accepts state-changing requests from the frontend origin (path ignored)', () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(guard.canActivate(ctx(m, 'http://localhost:3000'))).toBe(true);
  });

  it('rejects state-changing requests from another or a missing Origin with 403', () => {
    for (const origin of ['https://evil.example', 'http://localhost:3001', 'http://localhost:3000/', undefined]) {
      expect(() => guard.canActivate(ctx('POST', origin))).toThrow(new ForbiddenException('Request origin not allowed'));
    }
  });
});
